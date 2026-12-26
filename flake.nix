{
  description = "A basic flake with a shell";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  inputs.systems.url = "github:nix-systems/default";
  inputs.flake-utils = {
    url = "github:numtide/flake-utils";
    inputs.systems.follows = "systems";
  };

  outputs =
    { nixpkgs, flake-utils, ... }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};

        nodeModules = pkgs.importNpmLock.buildNodeModules {
          nodejs = pkgs.nodejs;
          npmRoot = ./.;
        };

        dist = pkgs.buildNpmPackage {
          pname = "watcher";
          version = "1.1.5";
          src = ./.;
          npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
          npmConfigHook = pkgs.importNpmLock.npmConfigHook;
          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp -r dist $out/dist
            runHook postInstall
          '';
        };
      in
      {
        devShells.default = pkgs.mkShell {
          npmDeps = nodeModules;

          packages = with pkgs; [
            nodejs
            importNpmLock.hooks.linkNodeModulesHook
          ];
        };

        packages.dockerImage = pkgs.dockerTools.buildImage {
          name = "ghcr.io/k2angel/watcher";
          tag = "latest";
          created = "now";

          runAsRoot = ''
            mkdir /app

            cp -r ${dist}/dist /app/dist
            cp ${./package.json} /app/package.json
            cp -r ${nodeModules}/node_modules /app/node_modules
          '';

          config = {
            WorkingDir = "/app";
            Env = [ "SSL_CERT_FILE=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt" ];

            Cmd = [
              "${pkgs.dumb-init}/bin/dumb-init"
              "${pkgs.nodejs}/bin/node"
              "dist/index.js"
            ];

            Volumes = {
              "/app/config.json" = { };
              "/app/attachments" = { };
            };
          };
        };
      }
    );
}
