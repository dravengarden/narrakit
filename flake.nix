{
  description = "narrakit — narration, alignment, and highlight toolkit";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        PLAYWRIGHT_DRIVER = "${pkgs.playwright-driver}";
        PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
        packages = [
          pkgs.bun
          pkgs.nodejs_24
          pkgs.just
          pkgs.biome
          pkgs.uv
          pkgs.python312
          pkgs.ffmpeg
        ];
      };
    };
}
