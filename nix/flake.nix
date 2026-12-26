{
  description = "Isolated coding-agent trial environment";
  inputs.nixpkgs.url = "nixpkgs";
  outputs = { self, nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      tools = pkgs.buildEnv {
        name = "trial-tools";
        paths = with pkgs; [ bash coreutils findutils gawk gnugrep gnused diffutils
          gitMinimal ripgrep file python3 uv ];
        pathsToLink = [ "/bin" ];
      };
      # Only the JavaScript feature task needs its project runtime.
      featureTools = pkgs.buildEnv {
        name = "feature-tools";
        paths = [ tools pkgs.nodejs ];
        pathsToLink = [ "/bin" ];
      };
      closure = pkgs.closureInfo { rootPaths = [ tools ]; };
      # Separate inputs for the host grader, never mounted in the agent sandbox.
      snapshot = rev: sha256: builtins.fetchTarball {
        name = rev;
        url = "https://codeload.github.com/more-itertools/more-itertools/tar.gz/${rev}";
        inherit sha256;
      };
      base = snapshot "38a26e64cb4527d8130cc1c64bb182cd3841946e" "sha256-HWqoz051fXcRS/XouuOKiE14OGVuqkcOYbw3IkIGJ24=";
      fixed = snapshot "9cb9bf106364ece6ec66890398dc82a723c850de" "sha256-Ii7TZAHaf2huHDSjrPzMyHQD3xaIU2iao4MgPXy/u3c=";
      projectDeps = pkgs.python3.withPackages (p: with p; [ pytest markupsafe trio hypothesis pretend tomli-w pyyaml ]);
      projectSources = import ./projects.nix;
      projects = pkgs.writeText "project-inputs.json" (builtins.toJSON projectSources);
      fieldTools = pkgs.buildEnv { name = "field-tools"; paths = [ tools pkgs.less ]; pathsToLink = [ "/bin" ]; };
      # Supply only extension metadata, not a second installed copy of the package.
      extensions = (builtins.fromTOML (builtins.readFile (projectSources.markdown.base + "/pyproject.toml"))).project.entry-points."markdown.extensions";
      metadata = pkgs.writeTextDir "Markdown-0.dist-info/entry_points.txt" ("[markdown.extensions]\n" + pkgs.lib.concatStrings (pkgs.lib.mapAttrsToList (k: v: "${k} = ${v}\n") extensions));
    in { packages.${system} = {
      field = pkgs.writeShellScriptBin "field" ''
        export FIELD_INPUTS=${projects}
        export FIELD_TOOLS=${fieldTools}
        export FIELD_DEPS=${projectDeps}/${pkgs.python3.sitePackages}:${metadata}
        export FIELD_CLOSURE=${pkgs.closureInfo { rootPaths = [ fieldTools projectDeps metadata ]; }}/store-paths
        exec ${self.packages.${system}.default}/bin/trials --field "$@"
      '';
      issue = pkgs.writeShellScriptBin "issue" ''
        export ISSUE_BASE=${base} ISSUE_FIXED=${fixed}
        exec ${self.packages.${system}.default}/bin/trials --issue "$@"
      '';
      default = pkgs.writeShellScriptBin "trials" ''
        export UV_WHEEL_MANIFEST=${pkgs.writeText "uv-wheels.json" (builtins.toJSON (import ./wheels.nix pkgs))}
        export TRIAL_TOOLS=${tools}
        export TRIAL_CLOSURE=${closure}/store-paths
        export FEATURE_TOOLS=${featureTools}
        export FEATURE_CLOSURE=${pkgs.closureInfo { rootPaths = [ featureTools ]; }}/store-paths
        export TRIAL_BWRAP=${pkgs.bubblewrap}/bin/bwrap
        # Only one writer may own the checkpoints or the shared quota gate.
        case " $* " in
          *' --plan '*|*' --check '*|*' --usage '*|*' --list '*) ;;
          *)
            exec 9<.
            ${pkgs.util-linux}/bin/flock -n 9 || { echo 'A benchmark is already running.' >&2; exit 1; }
            ;;
        esac
        exec ${pkgs.nodejs}/bin/node ./run.mjs "$@"
      '';
    }; };
}
