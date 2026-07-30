# Cocos Package Obfuscator

This is a Cocos Creator editor extension for obfuscating a package directory with safe defaults.

## What it does

- Copies the whole source directory to an output directory
- Obfuscates `.js` files with `javascript-obfuscator`
- Copies non-JS files as-is
- Skips `node_modules`, `.git`, `.svn`, `.hg`

## Safe defaults

- `renameProperties: false`
- `renameGlobals: false`
- `transformObjectKeys: false`
- `unicodeEscapeSequence: false`

These defaults avoid breaking common Cocos Creator, Electron, and Editor API calls.

## Install dependency

Run this in the package folder:

```powershell
cd "packages/Cocos Package Obfuscator"
npm install
```

## Suggested usage

1. Open the extension from the Creator package menu.
2. Select your package source directory.
3. Use a sibling output directory such as `xxx_obfuscated`.
4. Start with the safe preset.
5. Test the obfuscated package before release.
