let
  project = repo: before: beforeHash: after: afterHash:
    let source = rev: sha256: builtins.fetchTarball {
      name = rev;
      url = "https://codeload.github.com/${repo}/tar.gz/${rev}";
      inherit sha256;
    };
    in { inherit repo before after; base = source before beforeHash; fixed = source after afterHash; };
in {
  click = project "pallets/click"
    "4b24a6c8f6658ef89fd6db4dcaf8ee88eef75dfa" "sha256-ILZFJbl+0Hd7zkzZMrpdn/XNcMMP5H7IY5oUSF8sEzs="
    "7d05a59b9d46a415d85937630d1d812cf477f60a" "sha256-pihYW5vHrSVeAV9tgyoIXKGwL4BraUJxPzHo5+1t464=";
  jinja = project "pallets/jinja"
    "fbc3a696c729d177340cc089531de7e2e5b6f065" "sha256-2xUgNhdVw65LcNogbWA/CJ6hWmWkmjswTvqiQ1Ja8MA="
    "66587ce989e5a478e0bb165371fa2b9d42b7040f" "sha256-X2bZ3AiuNiIdlDdhKBybkI8Bwkd8fLgfFnujogsdaTE=";
  sqlparse = project "andialbrecht/sqlparse"
    "897eb2df8c0608b9ee4682e9728f669adf13595e" "sha256-/XC9+y/LtCN5Xenw+ylKwrYjnPei3Bzsd5NB5yWL7vo="
    "8f978caa7cc777d845d358bfc82ea30110395d32" "sha256-fZ47s8LDKbOYwEnQPZm7MvIzMj4Dv19jCnVrVAo6HQ0=";
  packaging = project "pypa/packaging"
    "15d35165020680d21772aea2a552c00dab30ed11" "sha256-0U/C38QRbfJ1Yxrqk+yhWPDfy1O2T0G6QW0apsjLsV0="
    "cd91074b050056e2013c08611370abb4138165e7" "sha256-gWwksCp5z0cweejvwb8XIkQJvWCbIk2pDpotn8d4Vdw=";
  markdown = project "Python-Markdown/markdown"
    "53f5516b43ac576ccbc2b8c1788d83d0c680111b" "sha256-Sn7FU6FKaLUT3Pb81vZrdtLVeX3GMnz00bLIUIKSua8="
    "479b67ede449136aaf90ee990be0138a727b7220" "sha256-217NxreAnmU7KpJQT//bl5JmgSf7qkfoknaVEknHZ44=";
}
