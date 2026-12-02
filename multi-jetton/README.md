# Egg SFT-Jetton (Tolk + Acton)

Отдельный от текущего Egg контракт: **один minter и один кошелёк на игрока**, в кошельке словарь
`kind_id -> баланс`. Виды: обычное яйцо, золотое, обсидиановое, cocoon (+ soulbound-значки).
Превращения между видами есть в коде, но **выключены** (флаг админа). Подробно: [docs/MULTI_JETTON.md](../docs/MULTI_JETTON.md).

```bash
export PATH="$HOME/.acton/bin:$PATH"
acton build
acton test          # 67 тестов
acton check && acton fmt --check
```

Фикстура `tests/fixtures/pruned-proof.boc` (настоящий pruned merkle proof) генерируется
`node multi-jetton/scripts/gen-pruned-proof.js` из корня репозитория.
