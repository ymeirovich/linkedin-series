import { writeFileSync } from 'node:fs';
writeFileSync('shared/timing.js', 'window.TIMING = { scenes: [0, 10] };\n');
