{
  description = "Texture desktop development shell";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  outputs = { nixpkgs, ... }: {
    devShells = nixpkgs.lib.genAttrs
      [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ]
      (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        # The Android app: nix develop .#android --impure, with NIXPKGS_ACCEPT_ANDROID_SDK_LICENSE=1 set once you have
        # accepted Google's Android SDK license (https://developer.android.com/studio/terms). See docs/android.md.
        android = let
          sdk = (import nixpkgs { inherit system; config.allowUnfree = true; }).androidenv.composeAndroidPackages {
            platformVersions = [ "37.0" ];
            buildToolsVersions = [ "36.0.0" "37.0.0" ];
            includeEmulator = false;
            includeSystemImages = false;
            includeNDK = false;
          };
        in pkgs.mkShell {
          packages = [ pkgs.nodejs pkgs.jdk21 ];
          ANDROID_HOME = "${sdk.androidsdk}/libexec/android-sdk";
          ANDROID_SDK_ROOT = "${sdk.androidsdk}/libexec/android-sdk";
          GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${sdk.androidsdk}/libexec/android-sdk/build-tools/37.0.0/aapt2";
        };
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs ] ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.electron ];
          shellHook = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
            export ELECTRON_SKIP_BINARY_DOWNLOAD=1
            export ELECTRON_OVERRIDE_DIST_PATH="${pkgs.electron}/bin"
          '';
        };
      });
  };
}
