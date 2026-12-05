# Player photos

Photo review: run node --experimental-strip-types scripts/photo-review.ts and open the local URL it prints. Reject checkboxes write keys to src/data/photos.rejected.json; rejected photos use the initials and flag fallback. Add --generate-only to recreate the contact sheet without starting the local save server.

Add a user supplied portrait as `public/players/<playerId>.jpg` (or `.png` or `.webp`). The auction tries `.jpg`, `.jpeg`, `.png`, and `.webp` in that order, then the approved local Commons image recorded in `src/data/photos.json`. Every local image needs a record containing author, licence, licence URL, and source URL.

Commons images must be CC0, public domain, CC BY, or CC BY-SA. Their author and licence appear directly below the portrait and on the Credits page. The fallback uses player initials, country flag, and category colour. Run `node --experimental-strip-types scripts/photo-status.ts` to list local, Commons, fallback, and missing-credit status.

The photo fetcher screens images locally with OpenCV's Haar face detector. Install Python and `opencv-python` before running it. It keeps only images with exactly one face at least 15% of the image width, crops to 4:5, and places the detected face centre at about 35% of the crop height. Image pixels are never uploaded to the detector or altered beyond this crop.
