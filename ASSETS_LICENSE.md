# Licenças de Assets — Space Invaders 3D

Este arquivo registra a origem e a licença de todos os assets utilizados no projeto.

## Assets Atuais no Repositório

| Caminho | Tipo | Origem | Licença |
| :--- | :--- | :--- | :--- |
| `public/assets/audio/shoot.wav` | SFX (tiro) | Projeto 2D original do autor ([SpaceInvaders](https://github.com/ORodrigoRezende/SpaceInvaders)) | Autor (uso acadêmico/pessoal) |
| `public/assets/audio/explosionSound.mp3` | SFX (explosão) | Projeto 2D original do autor | Autor (uso acadêmico/pessoal) |
| `public/assets/audio/damageSound.mp3` | SFX (dano) | Projeto 2D original do autor | Autor (uso acadêmico/pessoal) |
| `public/assets/audio/impactBarrierSound.mp3` | SFX (barreira) | Projeto 2D original do autor | Autor (uso acadêmico/pessoal) |
| `public/assets/audio/GameOverSound.mp3` | SFX (game over) | Projeto 2D original do autor | Autor (uso acadêmico/pessoal) |
| `public/assets/audio/musica.mp3` | Música de fundo | Projeto 2D original do autor | Autor (uso acadêmico/pessoal) |
| `src/render/OrbitalEnvironment.ts` | Skybox orbital, planeta com atmosfera Fresnel, anel, coroa solar e IBL procedural via `PMREMGenerator` | Autoral (shaders GLSL procedurais, REAL-01) | Mesma licença do repositório |
| `public/assets/models/invader_commander.glb` | Modelo 3D `.glb` (Invasor Fileira 0 / 40 pts — Cruzador Comandante) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `public/assets/models/invader_heavy.glb` | Modelo 3D `.glb` (Invasor Fileira 1 / 30 pts — Cruzador Pesado) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `public/assets/models/invader_striker.glb` | Modelo 3D `.glb` (Invasor Fileira 2 / 20 pts — Corveta Atacante) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `public/assets/models/invader_scout.glb` | Modelo 3D `.glb` (Invasor Fileira 3 / 10 pts — Interceptador Batedor) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `public/assets/models/barrier_asteroid.glb` | Modelo 3D `.glb` (Escudo orbital rochoso normalizado em `[-1, 1]`) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `public/assets/models/cockpit_frame.glb` | Modelo 3D `.glb` (Cabine militar tática: console inferior, colunas laterais, arco superior) | Autoral procedural via `scripts/generate-models.mjs` + Three.js `GLTFExporter` (REAL-02) | Mesma licença do repositório |
| `src/render/ProceduralTextures.ts` | Mapas PBR procedurais (`normalMap` Sobel, `roughnessMap`, `metalnessMap`, `rockAlbedo`, `fissureEmissive`) | Autoral (síntese procedural via `THREE.DataTexture`, REAL-02) | Mesma licença do repositório |
| `src/render/CockpitRig.ts` | Textura procedural de bordas/micro-reflexos e micro-arranhões do vidro do canopy (`canopyEdgeTexture`) | Autoral (síntese procedural via `THREE.DataTexture`, REAL-05) | Mesma licença do repositório |
| `src/render/AudioManager.ts` | Ambiência espacial contínua de cabine (zumbido de reator 55–110 Hz, ventilação filtrada e shimmer orbital) e alarme descendente de ruptura de casco (`playBreachAlarm`) | Autoral (síntese procedural via Web Audio `AudioBuffer`, REAL-06) | Mesma licença do repositório |

## Fontes Livres Aprovadas para Próximos Cards (REAL-03..REAL-07)

| Tipo de Asset | Fonte | Licença |
| :--- | :--- | :--- |
| Modelos 3D (`.glb`/`.gltf`) | [Kenney Space Kit](https://kenney.nl/assets/space-kit) e [Quaternius](https://quaternius.com/) (apenas pacotes CC0) | CC0 1.0 (Domínio Público) |
| HDRIs e Texturas PBR | [Poly Haven](https://polyhaven.com/) e [ambientCG](https://ambientcg.com/) | CC0 1.0 (Domínio Público) |
| Efeitos Sonoros 3D e Ambiência | [Freesound](https://freesound.org/) (filtro estrito **CC0 1.0** verificado por arquivo) | CC0 1.0 (Domínio Público) |
