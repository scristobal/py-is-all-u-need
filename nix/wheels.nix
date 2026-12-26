pkgs:
let
  wheel = url: hash: { name = builtins.baseNameOf url; value = toString (pkgs.fetchurl { inherit url hash; }); };
in builtins.listToAttrs [
  (wheel "https://files.pythonhosted.org/packages/d4/2b/04b8a15f3a1c77bc79ddf5c73875327f34b4fa75982df2b76e45e402d364/asttokens-3.0.2-py3-none-any.whl"
    "sha256-naExV/Wyi+zeC9N0/Gd9zTwpBhQmTv8JbxZ8RpzZ+TM=")
  (wheel "https://files.pythonhosted.org/packages/0f/a8/d352f623a8e8ff96f691e8483ce9297d7670c139fc264c8ecadf277438a8/libcst-1.10.0-cp314-cp314-manylinux_2_28_x86_64.whl"
    "sha256-EL57Wk83K8nqFhTP3g3F+Fyi5RjFk43F4gcRVAQ+eaY=")
  (wheel "https://files.pythonhosted.org/packages/6c/03/9f47ac82e023f7ef6f9372acb80e7213f8b3493769530bd09ec0dba1b2ac/pyyaml-6.0.5-cp314-cp314-manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64.whl"
    "sha256-M6QoInhYGL+3YiaAoESsYC/2VSxP1CsSbW/+7ggp4EE=")
]
