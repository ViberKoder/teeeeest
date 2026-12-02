# Egg Multi-Jetton: один контракт, много видов токена

Статус: прототип в песочнице, не аудирован, на mainnet не разворачивался.
Это **отдельный новый токен**: текущий Egg (`rolling_mintless_*`) и mainnet-запуск не затронуты.

Код: `contracts/contracts/multi_jetton_master.fc`, `multi_jetton_wallet.fc`, `imports/multi-*.fc`.
Обёртки и тесты: `contracts/wrappers/MultiJetton.ts`, `contracts/tests/MultiJetton.spec.ts`
(запуск: `cd contracts && npx jest tests/MultiJetton.spec.ts`).

## 1. Решение

Берём «вариант 1» (стиль ERC-1155): **один master и один wallet на игрока**, а баланс по видам
лежит в словаре внутри кошелька: `kind_id (uint32) -> Coins`. Вид это Egg, Gold, Obsidian, Diamond и т.д.
Master хранит реестр видов (лимит, флаги, метаданные), рецепты превращения и коммитмент для claim.

Совместимость с TEP-74, DEX и обозревателями сознательно не нужна. Кошельки (Tonkeeper и др.)
не покажут эти балансы, показывать их будет Mini App по get-методам и индексатору.

Язык: **FunC**, а не Tolk. В репозитории все контракты на FunC, сборка идёт через `@ton/blueprint 0.27`
с `tolk-js 0.6`, то есть Tolk там устаревший, а тесты и стек уже настроены под FunC.
Перенос на Tolk возможен позже, формат сообщений и хранилища от языка не зависит.

## 2. Идентификатор вида и свойства

* `kind_id`: `uint32`. Конвенция: 1 = Egg, 2 = Gold, 3 = Obsidian, 4 = Diamond.
* **Бит 31 (`0x80000000`) = soulbound**: вид нельзя передавать другому игроку (ачивки, статусы).
  Кошелёк проверяет это по самому id, без обращения к master. Свойство неизменяемо по построению.
* Реестр в master: `KindInfo = total_supply:Coins max_supply:Coins flags:uint8 meta:^Cell`.
  * `max_supply` (0 = без лимита) для Egg равен 1 млрд (в нано-единицах, 9 знаков).
  * `meta` это произвольная ячейка (картинка, множитель фарма, редкость, TEP-64-подобный контент).
  * `flags` зарезервированы под информационные свойства; на логику кошелька не влияют.

## 3. Хранилище (TL-B)

```
// master
storage$_ admin:MsgAddress content:^Cell wallet_code:^Cell
  tables:^[ kinds:(HashmapE 32 KindInfo) recipes:(HashmapE 32 Recipe) ]
  rolling:^[ merkle_root:uint256 epoch:uint32 signer_pubkey:uint256 is_paused:Bool ] = MasterStorage;
kind_info$_ total_supply:Coins max_supply:Coins flags:uint8 meta:^Cell = KindInfo;
recipe$_ in_kind:uint32 in_amount:Coins out_kind:uint32 out_amount:Coins enabled:Bool = Recipe;

// wallet (адрес = hash(StateInit(code, owner, master, signer)), НЕ зависит от вида)
storage$_ owner:MsgAddress master:MsgAddress code:^Cell
  balances:(HashmapE 32 Coins)
  rolling:^[ claimed:(HashmapE 32 Coins) cached_root:uint256 cached_epoch:uint32 signer_pubkey:uint256 ] = WalletStorage;
```

В корневой ячейке master 4 ссылки (максимум) поэтому два словаря вынесены в `tables`.

## 4. Сообщения

Опкоды это crc32 имён (см. `imports/multi-constants.fc`).

```
multi_transfer#8beb946e query_id:uint64 kind:uint32 amount:Coins to:MsgAddress response:MsgAddress
   custom_payload:(Maybe ^Cell) forward_ton:Coins forward_payload:(Maybe ^Cell)
multi_transfer_batch#885563ea query_id:uint64 items:(HashmapE 32 Coins) to:MsgAddress response:MsgAddress
   custom_payload:(Maybe ^Cell) forward_ton:Coins forward_payload:(Maybe ^Cell)   // до 16 видов, один получатель
multi_internal_transfer#0a5cb0d9 query_id kind amount from:MsgAddress response forward_ton forward_payload
multi_internal_batch#278b0d1b    query_id items from response forward_ton forward_payload
multi_burn#036ae470 query_id kind amount response           // wallet -> master: multi_burn_notification#4d2425cf
multi_claim#f05753fb query_id voucher:(Maybe ^Voucher) proof:^Cell response    // отдельный claim без перевода
multi_convert#0c3f87cf query_id recipe_id:uint32 times:uint32 response custom_payload:(Maybe ^Cell)
// админ (master): multi_register_kind#e393311e, multi_set_recipe#f6f47b11, multi_mint#55200a15,
//   update_merkle_root, update_signer, pause, unpause, change_admin, change_content (опкоды те же, что у текущего Egg)
// служебные: multi_claim_report#dd2a8101, multi_convert_request#9134b77c, multi_convert_apply#753db1f3, multi_convert_revert#45a711e0
```

Поведение:

* Перевод, burn, claim, convert выполняются в одной транзакции кошелька владельца; платит игрок обычной комиссией.
* Получатель, которого ещё нет, разворачивается вместе с `internal_transfer` (StateInit в сообщении), как в TEP-74.
* `bounced internal_transfer` возвращает сумму отправителю. **Исключение: bounced batch не восстанавливается**
  (тело bounce урезано до 256 бит и не вмещает словарь). Поэтому отправитель обязан приложить TON
  минимум `min_outbound` (в него входит 0.005 TON на вид), а лимит батча 16 видов.
* `forward_payload` у нас `Maybe ^Cell`, а не `Either` как в TEP-74.

## 5. Claim по merkle-корню и id вида (главный вопрос)

Лист дерева: ключ = адрес владельца (267 бит, как в TEP-177), значение:

```
leaf$_ start_from:uint48 expired_at:uint48 amounts:(HashmapE 32 Coins)   // kind_id -> КУМУЛЯТИВНАЯ сумма
```

Один лист на игрока, внутри все виды. Кошелёк хранит `claimed[kind]` и при claim:

1. проверяет подписанный voucher (`epoch`, `root`, подпись ed25519 ключом `signer`) или кэшированный корень;
2. проверяет merkle-proof и достаёт лист по адресу владельца;
3. для каждого вида из `amounts` считает `delta = cumulative - claimed[kind]` (если меньше, ошибка 806),
   зачисляет и обновляет `claimed`;
4. отправляет в master `claim_report` с дельтами, чтобы `total_supply` по каждому виду был точным.

Claim можно приложить как `custom_payload` к `multi_transfer`, `multi_transfer_batch`, `multi_convert`
или послать отдельным `multi_claim`. Игрок платит только за одну транзакцию.

**Масштаб (сотни миллионов игроков).** Дерево и все листья живут вне блокчейна (backend), в сети только
32-байтовый корень. Число видов не увеличивает число листьев: лист один на игрока, растёт только его
внутренний словарь (по ~5-6 байт на вид). Размер proof зависит от глубины дерева, а не от числа видов у других.
Замеры размера proof (случайные адреса, 2 вида в листе): 1 000 листьев = 593 байта, 100 000 листьев = 851 байт,
то есть около 39 байт на каждое удвоение числа игроков. Экстраполяция на 300 млн листьев: порядка 1.3 КБ (не измерено,
построение дерева в тесте на 1 млн листьев слишком долгое для песочницы, на backend нужна своя реализация дерева).
Стоимость claim линейна по числу видов,
у которых выросла сумма: см. газ в разделе 8, поэтому обновлять лист стоит только по реально изменившимся видам.

## 6. Рост словаря в кошельке

* Запись словаря: ключ 32 бита + `Coins` (4 бита длины + до 16 байт). Один вид около 8-12 байт вместе с метками узлов.
* Нулевой баланс удаляется из словаря, пустые виды места не занимают.
* Реалистично 4-30 видов на игрока: это 1-3 ячейки сверх базовых. Плата за хранение при 500 нанотон на ячейку
  за 65536 с составляет порядка 0.0003 TON в год за ячейку, то есть для игрока практически нулевая.
* Ограничение сверху задаёт не хранилище, а газ: перебор словаря при claim и batch (около 10k газа на вид, см. ниже).
  Рекомендация: до 64 видов в игре, батч не более 16, claim не более 16-20 изменившихся видов за раз
  (остальные подтягиваются следующим claim).
* Лимит блокчейна 65536 ячеек на аккаунт далёк от досягаемости. Вариант 2 (по контракту на пару владелец+вид)
  дороже: +0.01-0.02 TON деплоя на каждый новый вид у каждого игрока.

## 7. Превращение (рецепты)

Рецепт хранится в master: `recipe_id -> (in_kind, in_amount, out_kind, out_amount, enabled)`.
Игрок шлёт `multi_convert(recipe_id, times)`. Пример: рецепт 1 = 10 Egg -> 1 Gold, `times=3` это 30 Egg -> 3 Gold.

Честное отличие от идеи «всё атомарно внутри кошелька»: рецепты в master (единый источник правды, проверка
лимита `max_supply` по целевому виду), поэтому превращение это три сообщения подряд:

1. wallet -> master `convert_request` (ничего не списано);
2. master проверяет рецепт, лимит выходного вида, обновляет supply обоих видов и отвечает `convert_apply`;
3. wallet списывает вход и зачисляет выход одной операцией. Если игрок успел потратить вход
   (между 1 и 3), wallet шлёт `convert_revert`, master откатывает supply, баланс не меняется.

Итог: безопасно и без двойной траты, но с задержкой в две транзакции (секунды) и без отката при гонке на уровне одной транзакции.
Если нужна строгая атомарность, рецепты можно вшить в код кошелька, но тогда смена рецептов потребует нового кода и новых адресов кошельков.
Claim можно приложить к `convert`, тогда «заработанные офчейн Egg» превращаются в Gold одним действием игрока.

## 8. Газ (замеры из песочницы)

| Операция | Газ |
|---|---|
| обычный перевод одного вида | около 13 000 |
| первый claim (2 вида) + перевод + деплой кошелька получателя | около 30 000 |
| claim 41 вид (все с нуля) + перевод, дерево 2001 лист | около 444 000 |

Около 10k газа на каждый обновляемый вид. Цена газа на mainnet 400 нанотон за единицу, значит 41 вид это порядка 0.18 TON,
типичный claim 2-5 видов это порядка 0.01-0.03 TON. Кошелёк требует приложить достаточно TON (константы
`claim_gas_consumption`, `claim_report_ton`, `per_item_ton`), избыток возвращается на `response`.

## 9. Интеграция с лимитом 1 млрд и текущим backend

* `max_supply` по виду (Egg = 1e9 * 1e9 нано) **жёстко** ограничивает admin `mint` и выход `convert`.
* **Claim ограничен только мягко**: кошелёк зачисляет по подписанному корню, `claim_report` лишь увеличивает
  `total_supply` и не может отклонить зачисление. Гарантия лимита это инвариант backend: подписывать корни, где
  `сумма cumulative[kind] по всем игрокам + minted + converted <= max_supply[kind]`. Это тот же принцип, что
  `JETTON_MAX_SUPPLY_NANO` в текущем backend; нужно расширить его до проверки по каждому виду.
* Изменения backend: лист дерева становится `{start_from, expired_at, amounts: kind->cumulative}`
  (класс `MultiAirdropTree` в `wrappers/MultiJetton.ts` показывает формат), Proof API отдаёт `multi_rolling_claim`.
  Это **не TEP-177** (другой лист и опкод), поэтому Tonkeeper/MyTonWallet такой claim не подставят, его формирует Mini App.
* Accounting `claim_report` приходит позже самого зачисления (асинхронно, но порядок от одного кошелька к master сохраняется).
  Поэтому `convert` сразу после claim видит корректный supply.

## 10. Риски и открытые вопросы

* **Нет аудита.** Нужен независимый аудит перед деньгами. Сейчас покрыто 14 тестами песочницы.
* Видимость для игроков: нет в кошельках и обозревателях. Для Egg как «главной монеты» стоит заранее решить
  wrap/unwrap в обычный TEP-74 Jetton (burn в multi-кошельке, mint в стандартном Jetton через мост-контракт). **Не реализовано.**
* Адрес кошелька зависит от `signer_pubkey`, поэтому ротация ключа меняет адреса новых кошельков (так же устроен текущий Egg).
  Старые кошельки хранят свой ключ и не принимают vouchers нового; план ротации нужен до запуска.
* Админ может менять корень, рецепты, регистрировать виды и минтить: нужен multisig и таймлок на mainnet.
* `bounced` batch не восстанавливается (см. раздел 4).
* Вид, которого нет в реестре, при claim зачисляется кошельком (кошелёк реестр не знает), а `claim_report` по нему игнорируется.
  Backend не должен подписывать корни с незарегистрированными видами.
* Не реализовано: изменение `meta`/`max_supply` вида после регистрации, многовходовые рецепты (сейчас 1 вход -> 1 выход),
  `change_wallet_code`, TEP-64 get-метод метаданных по виду (есть только `get_kind`).

## 11. Get-методы

* master: `get_multi_data`, `get_kind(kind)`, `get_recipe(id)`, `get_wallet_address(owner)`, `get_merkle_root`, `get_signer_pubkey`, `get_is_paused`.
* wallet: `get_wallet_data` (owner, master, словарь балансов), `get_kind_balance(kind)`, `get_claimed(kind)`, `get_claim_state`.
