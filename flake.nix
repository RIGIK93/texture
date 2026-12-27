{
  description = "Texture desktop app and development shell";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    # The `pi` agent harness, built from upstream's main branch.
    # flake.lock pins the commit: nix flake update pi
    pi.url = "github:earendil-works/pi";
  };

  outputs =
    { nixpkgs, pi, ... }:
    let
      inherit (nixpkgs) lib;

      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      linuxSystems = [
        "x86_64-linux"
        "aarch64-linux"
      ];

      mkPackages =
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          texture = pkgs.callPackage ./nix/package.nix {
            pi = pi.packages.${system}.default;
          };
        in
        {
          inherit texture;
          default = texture;
        };

      mkApps =
        system:
        let
          pkg = (mkPackages system).default;
        in
        {
          default = {
            type = "app";
            program = lib.getExe pkg;
          };
        };

      mkShells =
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          inherit (pkgs.stdenv.hostPlatform) isLinux;

          # Tools available in every shell.
          commonPackages = [
            pkgs.nodejs
            pi.packages.${system}.default
          ];

          # The Android SDK is unfree, so it needs its own nixpkgs instance.
          androidSdk =
            (import nixpkgs {
              inherit system;
              config.allowUnfree = true;
            }).androidenv.composeAndroidPackages
              {
                platformVersions = [ "37.0" ];
                buildToolsVersions = [
                  "36.0.0"
                  "37.0.0"
                ];
                includeEmulator = false;
                includeSystemImages = false;
                includeNDK = false;
              };

          androidHome = "${androidSdk.androidsdk}/libexec/android-sdk";
        in
        {
          default = pkgs.mkShell {
            packages = commonPackages ++ lib.optional isLinux pkgs.electron;

            # On Linux, use the Nix-provided Electron instead of downloading one.
            shellHook = lib.optionalString isLinux ''
              export ELECTRON_SKIP_BINARY_DOWNLOAD=1
              export ELECTRON_OVERRIDE_DIST_PATH="${pkgs.electron}/bin"
            '';
          };

          # The Android app: nix develop .#android --impure, with
          # NIXPKGS_ACCEPT_ANDROID_SDK_LICENSE=1 set once you have accepted
          # Google's Android SDK license (https://developer.android.com/studio/terms).
          # See docs/android.md.
          android = pkgs.mkShell {
            packages = commonPackages ++ [ pkgs.jdk21 ];

            ANDROID_HOME = androidHome;
            ANDROID_SDK_ROOT = androidHome;
            GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${androidHome}/build-tools/37.0.0/aapt2";
          };
        };
    in
    {
      packages = lib.genAttrs linuxSystems mkPackages;
      apps = lib.genAttrs linuxSystems mkApps;
      overlays.default = final: prev: {
        texture = final.callPackage ./nix/package.nix {
          pi = pi.packages.${final.stdenv.hostPlatform.system}.default;
        };
      };
      devShells = lib.genAttrs systems mkShells;
    };
}
