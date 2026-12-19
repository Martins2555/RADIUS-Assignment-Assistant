// VS Code "Dark+" and "Light+" colours for code blocks (class names come from highlight.js
// plus three small extras added in syntax.js: hljs-ctrl, hljs-call and hljs-var).
export const VS_CSS = `
.code-block .vs{background:var(--vs-bg);color:var(--vs-fg)}
.code-block .vs-dark{--vs-bg:#1e1e1e;--vs-fg:#d4d4d4;--vs-kw:#569cd6;--vs-ctrl:#c586c0;--vs-str:#ce9178;--vs-com:#6a9955;--vs-num:#b5cea8;--vs-fn:#dcdcaa;--vs-type:#4ec9b0;--vs-var:#9cdcfe;--vs-re:#d16969;--vs-tag:#569cd6;--vs-tagp:#808080;--vs-attr:#9cdcfe;--vs-sel:#d7ba7d;--vs-meta:#c586c0}
.code-block .vs-light{--vs-bg:#ffffff;--vs-fg:#1f1f1f;--vs-kw:#0000ff;--vs-ctrl:#af00db;--vs-str:#a31515;--vs-com:#008000;--vs-num:#098658;--vs-fn:#795e26;--vs-type:#267f99;--vs-var:#001080;--vs-re:#811f3f;--vs-tag:#800000;--vs-tagp:#800000;--vs-attr:#e50000;--vs-sel:#800000;--vs-meta:#af00db}
.code-block .vs .hljs-keyword,.code-block .vs .hljs-literal,.code-block .vs .hljs-selector-tag,.code-block .vs .hljs-doctag{color:var(--vs-kw)}
.code-block .vs .hljs-ctrl{color:var(--vs-ctrl)}
.code-block .vs .hljs-string,.code-block .vs .hljs-regexp.hljs-string,.code-block .vs .hljs-template-variable.hljs-string{color:var(--vs-str)}
.code-block .vs .hljs-regexp{color:var(--vs-re)}
.code-block .vs .hljs-comment,.code-block .vs .hljs-quote{color:var(--vs-com)}
.code-block .vs .hljs-number,.code-block .vs .hljs-bullet{color:var(--vs-num)}
.code-block .vs .hljs-title,.code-block .vs .hljs-title.function_,.code-block .vs .hljs-call,.code-block .vs .hljs-section{color:var(--vs-fn)}
.code-block .vs .hljs-title.class_,.code-block .vs .hljs-title.class_.inherited__,.code-block .vs .hljs-type,.code-block .vs .hljs-built_in{color:var(--vs-type)}
.code-block .vs .hljs-var,.code-block .vs .hljs-variable,.code-block .vs .hljs-params,.code-block .vs .hljs-property,.code-block .vs .hljs-attr,.code-block .vs .hljs-attribute,.code-block .vs .hljs-symbol{color:var(--vs-var)}
.code-block .vs .hljs-meta,.code-block .vs .hljs-meta .hljs-keyword{color:var(--vs-meta)}
.code-block .vs .hljs-meta .hljs-string{color:var(--vs-str)}
.code-block .vs .hljs-tag{color:var(--vs-tagp)}
.code-block .vs .hljs-tag .hljs-name,.code-block .vs .hljs-name{color:var(--vs-tag)}
.code-block .vs .hljs-tag .hljs-attr{color:var(--vs-attr)}
.code-block .vs .hljs-tag .hljs-string{color:var(--vs-str)}
.code-block .vs .hljs-selector-class,.code-block .vs .hljs-selector-id,.code-block .vs .hljs-selector-attr,.code-block .vs .hljs-selector-pseudo{color:var(--vs-sel)}
.code-block .vs .hljs-subst,.code-block .vs .hljs-punctuation,.code-block .vs .hljs-operator{color:var(--vs-fg)}
.code-block .vs .hljs-deletion{color:var(--vs-str)}
.code-block .vs .hljs-addition{color:var(--vs-num)}
.code-block .vs .hljs-emphasis{font-style:italic}
.code-block .vs .hljs-strong{font-weight:700}
`
