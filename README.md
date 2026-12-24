# Bingo spotter

A web page that plays 75-ball bingo with you. Prop an iPhone over your paper card; the page reads the card, listens to the caller, and shows you which squares to mark. It tells you when any row, column or diagonal is complete.

## Put it online

The camera and microphone need an `https://` address. With GitHub Pages:

1. In the repository, open **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick the branch that holds these files and the `/ (root)` folder, then save.

Open the address it gives you in Safari on the phone.

## Play

1. Prop the phone so the whole card is in view, then tap **Start camera**.
2. Drag the four dots to the outer corners of the number squares, leaving out the B-I-N-G-O heading. Tap **Read card**.
3. Check the numbers, then tap **Start listening** and allow the microphone.
4. When a called number is on your card, its square glows on the video for 8 seconds.

Calls need a letter and a number ("B 12"). If the page isn't sure what it heard, it asks. If it misses a call, tap that square. Tap **Realign** if the phone or card moves.

The page works out bingo from the numbers called. It does not check what you have dabbed.

## Privacy

The camera picture never leaves the phone. Safari's speech recognition may send sound to Apple.

## Develop

There is no build step. `npm start` serves the page at `http://localhost:8000`, and `npm test` runs the logic tests.

Bundled in `vendor/`: [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0) and the Bowlby One font (OFL).
