# Space Invaders 3D (Primeira Pessoa)

Releitura 3D em primeira pessoa do projeto 2D [SpaceInvaders](https://github.com/ORodrigoRezende/SpaceInvaders) (C/Raylib), executando diretamente no navegador.

## Stack Obrigatória

- **Three.js** — renderização 3D WebGL em primeira pessoa
- **Vite** — servidor de desenvolvimento (`npm run dev`) e build
- **Vitest** — testes unitários da lógica de jogo pura (`src/core/`)
- **TypeScript + ESLint** — tipagem estrita e lint (incluindo isolamento arquitetural de `src/core/`)

## Decisões de Design Refinadas

- **Controles (2B):** movimentação lateral (`A`/`D` ou `←`/`→`) + leve rotação de mira com o mouse (cone frontal ±25° yaw / ±15° pitch) + disparo com clique ou `Espaço`.
- **Formação 3D (3A):** sensação contínua de avançar para frente; formação `4×7` escalonada em profundidade com leve degrau em altura para eliminar uma fileira por vez.
- **Reagrupamento lateral:** ao eliminar um invasor no meio de uma fileira, os demais inimigos laterais da mesma fileira convergem para ocupar o espaço vazio.
- **Derrota por invasão:** se o jogador não eliminar a tempo e um invasor alcançar a linha da base, o inimigo captura/engole a nave (Game Over imediato).
- **Regras preservadas do 2D:** pontuação `10/20/30/40` por fileira, `3` vidas, `5` barreiras destrutíveis (`5` impactos), ondas progressivas (`nivel += 0.5`), colisão projétil×projétil, flash vermelho de dano (`0.8s`) e últimos `5` placares (`localStorage`).

## Como Executar

```bash
npm install
npm run dev
```

## Roadmap de Cards

1. **CARD-01** — Setup, arquitetura (`core/` vs `render/`), cena espacial 3D, iluminação e câmera FPS
2. **CARD-02** — Jogador, movimentação lateral, mira com mouse (2B) e disparo
3. **CARD-03** — Formação 3D (3A), avanço, reagrupamento lateral e tiros inimigos
4. **CARD-04** — Colisões 3D, pontuação, vidas e captura da nave
5. **CARD-05** — 5 escudos/barreiras 3D destrutíveis
6. **CARD-06** — Ondas progressivas, HUD, telas (Home/Game Over), placar (`localStorage`) e reinício
7. **CARD-07** — Áudio, partículas de explosão, flash de dano e polimento/FPS
