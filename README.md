# phone walk trace

I wanted to see what a web page can work out about you with every permission switched off. This one draws the path you walk through your home using only the phone's motion sensors. No GPS, no camera, no mic. On my phone Chrome handed it the data without asking. Nothing is recorded and nothing is sent anywhere.

## Run it

The phone only gives a page motion data on a secure address (https or localhost). I ran it on my own network like this:

    python -m http.server 8765

Then in Chrome on the phone, add `http://<your PC's address>:8765` to `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, relaunch, and open that address. Take it back out of the flag when you are done. Any static https host works too, and then you don't need the flag.

Hold the phone flat, screen up, and walk. Don't tap anything.

On a laptop it just says NO MOTION DATA.

## What you see

* A step count.
* The trail. Every step is a dot, and it turns when you turn. The hollow ring is where you started.

## Files

* walk.js: all the detection and geometry
* walk.test.js: checks on simulated signals, run with `node --test`
* app.js: sensors in, drawing out
* index.html and style.css: the one screen

`?replay` plays back a recorded `capture.json` placed next to the page. It is labelled REPLAY on screen. My recordings are not in the repo.

## Limits

* I only tested it on one phone, Chrome on Android. I did not test an iPhone. Safari there is supposed to ask first.
* Chrome has a "Motion sensors" site setting. It is on by default.
* The trail is a shape, not a map. It does not know where you started and it has no distances.
* The step count was off by 2 or 3 in 50. A turn I would call 90 degrees read as 91.
* The direction comes from the gyro, so it drifts slowly.
* I only tested it held flat in the hand, screen up.
* It only works while the page is in front with the screen on. It keeps the screen on by itself.
* It is a hobby hack. Your results will vary.
