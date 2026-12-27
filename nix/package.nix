{
  lib,
  buildNpmPackage,
  electron,
  makeDesktopItem,
  copyDesktopItems,
  makeWrapper,
  nodejs,
  pi ? null,
}:
let
  packageJson = lib.importJSON ../package.json;
  appId = packageJson.build.appId;
in
buildNpmPackage {
  pname = "texture";
  inherit (packageJson) version;

  src = lib.cleanSourceWith {
    src = ../.;
    filter =
      path: type:
      let
        name = baseNameOf path;
      in
      lib.cleanSourceFilter path type
      && !(builtins.elem name [
        ".github"
        ".jj"
        "android"
        "docs"
        "nix"
        "node_modules"
        "tools"
        ".dockerignore"
        ".gitignore"
        "Dockerfile"
        "README.md"
        "capacitor.config.json"
        "flake.lock"
        "flake.nix"
      ]);
  };

  npmDepsHash = "sha256-HiQ98ZPoQxPRbLLIoa4niIuo0SwLpXNZRJ9uwzX6Hv4=";

  env.ELECTRON_SKIP_BINARY_DOWNLOAD = "1";

  # Install production dependencies only; Electron comes from nixpkgs.
  npmFlags = [ "--omit=dev" ];
  dontNpmBuild = true;

  nativeBuildInputs = [
    copyDesktopItems
    makeWrapper
  ];

  desktopItems = [
    (makeDesktopItem {
      name = appId;
      desktopName = "Texture";
      comment = packageJson.description;
      exec = "texture %U";
      icon = appId;
      categories = [ "Development" ];
      startupWMClass = "texture";
    })
  ];

  installPhase = ''
    runHook preInstall

    local appDir="$out/share/texture"
    mkdir -p "$appDir" "$out/bin" \
      "$out/share/icons/hicolor/scalable/apps" \
      "$out/share/icons/hicolor/512x512/apps"

    cp -r *.cjs *.mjs *.js index.html style.css icon.png icon.svg LICENSE package.json pi node_modules "$appDir/"

    # Match the pdfjs-dist trimming in package.json build.files.
    rm -rf "$appDir/node_modules/@napi-rs"

    install -Dm644 icon.svg "$out/share/icons/hicolor/scalable/apps/${appId}.svg"
    install -Dm644 icon.png "$out/share/icons/hicolor/512x512/apps/${appId}.png"

    makeWrapper ${lib.getExe electron} "$out/bin/texture" \
      --add-flags "$appDir" \
      --add-flags "\''${NIXOS_OZONE_WL:+\''${WAYLAND_DISPLAY:+--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations}}" \
      --suffix PATH : "${lib.makeBinPath ([ nodejs ] ++ lib.optional (pi != null) pi)}"

    runHook postInstall
  '';

  meta = {
    description = packageJson.description;
    homepage = packageJson.homepage;
    license = lib.licenses.mit;
    mainProgram = "texture";
    platforms = lib.platforms.linux;
  };
}
