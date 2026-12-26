# Reference viewer code

The animation rest-pose/static-track preparation, flight control-surface hinge mapping and studio environment approach are adapted from the supplied `example/F22` reference.

MIT License

Copyright (c) 2026 Patrapong

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

# Rain on glass

The simulator, helpers and drop sprites in `src/render/weather/rainny/` come from the supplied `example/rainny` demo. The rain and glass shaders and their rendering passes are adapted from the same demo. As credited in its README, the drop sprites, micro-droplet layer and refraction originate in RainEffect by Lucas Bebber (Codrops).

# Menu fonts

Barlow, Barlow Condensed (Copyright 2017 The Barlow Project Authors), IBM Plex Mono and IBM Plex Sans Thai (Copyright © 2017 IBM Corp.) are bundled through the `@fontsource/*` packages. All four are licensed under the SIL Open Font License, Version 1.1 (https://openfontlicense.org). The full license text ships with each package in `node_modules/@fontsource/*/LICENSE`.

# Input prompt icons

Keyboard and mouse prompt icons in `public/assets/input_prompts/Keyboard_and_Mouse/` are from Kenney's Input Prompts pack (https://kenney.nl/assets/input-prompts), released under Creative Commons Zero (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/). Attribution is not required; it is given here as thanks.

# Sound effects

Game sounds in `public/assets/audio/` are trimmed, looped and levelled by `scripts/build-audio.mjs` from originals kept in `sound-source/select_sound/`; `public/assets/audio/manifest.json` lists the source and licence of each file.

- Pixabay (https://pixabay.com): jet, afterburner, wind, sonic boom, fly-by, gun, missile and lock-warning sounds, under the Pixabay Content License (https://pixabay.com/service/license-summary/). Attribution is not required.
- Sonniss GDC 2026 Game Audio Bundle (https://sonniss.com/gameaudiogdc): explosions, the metal hit and the flare thunks, by Epic Stock Media, Federico Soler, The Noisery and Ivo Vicic, under the bundle's royalty-free licence (`sound-source/select_sound/License - GDC Game Audio.pdf`). Attribution is not required.

# Moon texture

The moon in the sky uses the 2K moon map by Solar System Scope (https://www.solarsystemscope.com/textures/), based on NASA elevation and imagery data and licensed under Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/). The original is kept in `scripts/sky/2k_moon.jpg`. `scripts/sky/moon.py` changes it: `public/assets/sky/moon.webp` shows the near side as a disc, made smaller and with more contrast.

# Ocean waves

The wave simulation and surface rendering in `src/render/water/` are adapted from the supplied `example/ultra-water` project.

MIT License

Copyright (c) 2026 Humpalumps

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
