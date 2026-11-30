# Dominó Infinito

Jogo de realidade aumentada para o navegador: desenhe com o dedo no chão da sua casa, enfileire centenas de dominós e derrube tudo de uma vez.

**Jogar:** https://gabrielseibel.github.io/domino-infinito/

## Como jogar
1. Abra o link no Chrome de um Android compatível com ARCore (Google Play Services para AR instalado) e toque em **Começar em AR**.
2. Aponte para o chão e mova o celular devagar. Os pontinhos rosa mostram onde o app já enxergou a superfície.
3. Arraste o dedo pela tela para enfileirar dominós. Solte e arraste de novo perto da última peça para continuar a mesma fila.
4. Toque em **Derrubar!**. Depois use **Levantar** para montar tudo de novo, ou veja **em câmera lenta**.

Extras: **Espiral** monta uma espiral automática de ~170 peças; o modo **Crescentes** faz cada peça ficar 3% maior que a anterior (amplificação de dominó); dá para escolher entre as cores Arco-íris, Neon e Madeira. Quando a fila trava, toque numa peça em pé para empurrá-la.

**Testar sem câmera** abre uma sala virtual com mesa e chão, em qualquer navegador (botão direito ou dois dedos giram a câmera).

## Como funciona
- **WebXR** (`immersive-ar` + `hit-test` + `dom-overlay`): vários raios de hit-test por quadro alimentam um mapa de superfícies em células de 4 cm, que vira chão físico e recebe as sombras.
- **Física com Rapier (WASM)**: cada dominó é um corpo rígido que começa dormindo; o passo é de 1/180 s para peças finas de 1 cm, com câmera lenta pelo próprio passo da simulação.
- **three.js r170** com `InstancedMesh` (até 900 peças em uma chamada de desenho), sombras suaves e iluminação de ambiente.
- Sons sintetizados na hora (Web Audio), sem arquivos de áudio. Vibração curta a cada peça.

## Rodar localmente
```
python3 -m http.server 8080
```
Abra `http://localhost:8080`. O AR precisa de HTTPS no celular (o GitHub Pages já serve assim).

## Licenças
three.js (MIT) e Rapier (Apache 2.0), incluídos na pasta `vendor/` com suas licenças.
