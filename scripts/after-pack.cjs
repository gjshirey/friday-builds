const fs = require('node:fs');
const path = require('node:path');

/**
 * electron-builder afterPack hook.
 * Embeds assets/icon.ico and Windows VersionInfo directly into Friday Builds.exe
 * using pure-JS `resedit` so the desktop shortcut, taskbar, and Explorer show
 * our custom icon on both local Windows (without Developer Mode) and CI.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const { Data, NtExecutable, NtExecutableResource, Resource } = await import('resedit');
  const productName = context.packager.appInfo.productName;
  const version = context.packager.appInfo.version;
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const icoPath = path.join(context.packager.projectDir, 'assets', 'icon.ico');

  if (!fs.existsSync(exePath) || !fs.existsSync(icoPath)) {
    throw new Error(`afterPack expected both ${exePath} and ${icoPath}`);
  }

  const exeBuffer = fs.readFileSync(exePath);
  const exe = NtExecutable.from(exeBuffer, { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  // Replace every icon group in the Electron binary with our multi-size assets/icon.ico
  const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
  const iconData = iconFile.icons.map((item) => item.data);
  const existingGroups = Resource.IconGroupEntry.fromEntries(res.entries);
  if (existingGroups.length > 0) {
    for (const group of existingGroups) {
      Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, iconData);
    }
  } else {
    Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, iconData);
  }

  // Update Windows PE VersionInfo metadata so Task Manager & Properties show Friday Builds
  const versionParts = version.split('-')[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
  const [major = 0, minor = 0, patch = 0, build = 0] = versionParts;
  const versionInfos = Resource.VersionInfo.fromEntries(res.entries);
  if (versionInfos.length > 0) {
    for (const vi of versionInfos) {
      vi.setFileVersion(major, minor, patch, build, 1033);
      vi.setProductVersion(major, minor, patch, build, 1033);
      for (const lang of vi.getAllLanguagesForStringValues()) {
        vi.setStringValues(lang, {
          CompanyName: 'Friday Builds',
          FileDescription: 'Friday Builds — Desktop Game Jam Launcher',
          FileVersion: version,
          InternalName: productName,
          LegalCopyright: 'Copyright © 2026 Friday Builds',
          OriginalFilename: `${productName}.exe`,
          ProductName: productName,
          ProductVersion: version,
        });
      }
      vi.outputToResourceEntries(res.entries);
    }
  }

  res.outputResource(exe);
  const outBuffer = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, outBuffer);
  console.log(`  • Embedded custom icon (${iconFile.icons.length} sizes) and VersionInfo into ${path.basename(exePath)}`);
};
