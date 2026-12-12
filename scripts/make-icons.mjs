#!/usr/bin/env node
/**
 * THE APP ICON, IN THE FORMS THE PACKAGER NEEDS.
 *
 * electron-builder converts a PNG into an .icns and an .ico with its own icon
 * tool, and that tool crashes on the Node versions this repository supports:
 *
 *   ReferenceError: require is not defined in ES module scope
 *     at .../electron-builder/icons@1.2.3/icons-bundle/icon-tool.js:620:18
 *
 * The bundle mixes `import` and `require`, so node's module detection loads it
 * as ESM (node's syntax detection is on by default from 22.7) and the
 * `require` in it is undefined. So the icons are made here instead, and the
 * packager is pointed at the finished files - it never converts anything:
 *
 *   - the .icns is made with `iconutil`, which macOS ships;
 *   - the .ico is written here, with the PNGs inside it - the ICO format has
 *     carried PNG-compressed entries since Windows Vista, and every Windows
 *     that can run Electron 45 reads them;
 *   - the Linux set is a directory of `<size>x<size>.png`, which is what
 *     electron-builder's Linux target installs into `hicolor`.
 *
 * MEASURED 2026-12-12: `iconutil` refuses a set whose directory does not end
 * in `.iconset` ("Invalid Iconset"), and it needs `--output`, not a second
 * positional argument.
 *
 * Run: npm run icons
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = join(ROOT, 'public', 'sands-icon.png');
const PUBLIC = join(ROOT, 'public');
const LINUX_SET = join(ROOT, 'resources', 'icons');

/** THE SIZES THE PACKAGER AND THE DESKTOP WANT. */
const ICNS_SIZES = [16, 32, 128, 256, 512];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];

/** A PNG OF A GIVEN SIZE, MADE FROM THE SOURCE. */
function pngOfSize(size, out) {
  execFileSync('sips', ['-z', String(size), String(size), SOURCE, '--out', out]);
  return readFileSync(out);
}

/**
 * THE .ICNS: an icon set, and the tool that packs it.
 *
 * The set is a directory whose name ends in `.iconset`, and every size comes
 * twice: at one pixel per point and at two.
 */
function makeIcns() {
  const set = mkdtempSync(join(tmpdir(), 'caprivesands-icons-'));
  const iconset = join(set, 'CapriveSands.iconset');
  mkdirSync(iconset);
  try {
    for (const size of ICNS_SIZES) {
      const at = (scale) => join(iconset, `icon_${size}x${size}${scale > 1 ? `@${scale}x` : ''}.png`);
      pngOfSize(size, at(1));
      pngOfSize(size * 2, at(2));
    }
    execFileSync('iconutil', ['-c', 'icns', iconset, '--output', join(PUBLIC, 'sands-icon.icns')]);
  } finally {
    rmSync(set, { recursive: true, force: true });
  }
}

/**
 * THE .ICO.
 *
 * The header is six bytes, every image is sixteen bytes of directory, and the
 * PNG follows. A PNG-compressed entry is what Windows Vista and later read.
 */
function makeIco() {
  const images = ICO_SIZES.map((size) => {
    const png = pngOfSize(size, join(tmpdir(), `caprivesands-ico-${size}.png`));
    rmSync(join(tmpdir(), `caprivesands-ico-${size}.png`), { force: true });
    return { size, png };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(images.length * 16);
  const payloads = [];
  let offset = header.length + directory.length;

  images.forEach((image, index) => {
    const at = index * 16;
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, at); // 256 is written as 0
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, at + 1);
    directory.writeUInt8(0, at + 2); // colours in the palette
    directory.writeUInt8(0, at + 3); // reserved
    directory.writeUInt16LE(1, at + 4); // colour planes
    directory.writeUInt16LE(32, at + 6); // bits per pixel
    directory.writeUInt32LE(image.png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += image.png.length;
    payloads.push(image.png);
  });

  writeFileSync(join(PUBLIC, 'sands-icon.ico'), Buffer.concat([header, directory, ...payloads]));
}

/**
 * THE LINUX SET.
 *
 * electron-builder's Linux target installs every `<size>x<size>.png` of the
 * directory into `usr/share/icons/hicolor/<size>x<size>/apps/`, and the
 * desktop entry names the icon after the executable.
 */
function makeLinuxSet() {
  mkdirSync(LINUX_SET, { recursive: true });
  for (const size of LINUX_SIZES) {
    pngOfSize(size, join(LINUX_SET, `${size}x${size}.png`));
  }
}

/**
 * THE TRAY ICONS.
 *
 * The menu bar draws small images: a 512x512 status item is not drawn at all.
 * MEASURED 2026-12-12: a tray holding the 512 PNG showed nothing in the menu
 * bar, and the same tray holding a 16 and a 32 showed both.
 *
 * So the tray gets its own mark, drawn in lines only, and it is a TEMPLATE
 * image: black on transparent, so macOS paints it in the menu bar's own
 * colour and it stays readable in light and dark.
 */
function makeTrayIcons() {
  const source = join(PUBLIC, 'tray-icon.svg');
  const set = mkdtempSync(join(tmpdir(), 'caprivesands-tray-'));
  try {
    // `sips` and not `qlmanage`: `qlmanage` draws the page on a white card,
    // and a template image needs the background to stay transparent.
    // MEASURED 2026-12-12: the corner alpha is 0 from `sips` and 255 from
    // `qlmanage`.
    const made = join(set, 'tray.png');
    execFileSync('sips', ['-s', 'format', 'png', source, '--out', made]);
    execFileSync('sips', ['-z', '16', '16', made, '--out', join(PUBLIC, 'tray-icon.png')]);
    execFileSync('sips', ['-z', '32', '32', made, '--out', join(PUBLIC, 'tray-icon@2x.png')]);
  } finally {
    rmSync(set, { recursive: true, force: true });
  }
}

makeIcns();
makeIco();
makeLinuxSet();
makeTrayIcons();
console.log(
  'the icons are made: public/sands-icon.icns, public/sands-icon.ico, public/tray-icon.png, resources/icons/',
);
