/** Unicode mathematics to LaTeX. */

const COMMANDS = `α alpha β beta γ gamma δ delta ε varepsilon ϵ epsilon ζ zeta η eta θ theta ϑ vartheta ι iota κ kappa ϰ varkappa
λ lambda μ mu ν nu ξ xi π pi ϖ varpi ρ rho ϱ varrho σ sigma ς varsigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega
Γ Gamma Δ Delta Θ Theta Λ Lambda Ξ Xi Π Pi Σ Sigma Υ Upsilon Φ Phi Ψ Psi Ω Omega µ mu
× times ÷ div ± pm ∓ mp ⋅ cdot · cdot ∗ ast ∘ circ ∙ bullet • bullet ⊕ oplus ⊖ ominus ⊗ otimes ⊙ odot ⊘ oslash
≤ leq ≥ geq ≠ neq ≈ approx ≡ equiv ≅ cong ∼ sim ≃ simeq ≪ ll ≫ gg ∝ propto ≺ prec ≻ succ ⪯ preceq ⪰ succeq ≍ asymp ≐ doteq
∈ in ∉ notin ∋ ni ⊂ subset ⊃ supset ⊆ subseteq ⊇ supseteq ⊄ nsubseteq ⊊ subsetneq ∩ cap ∪ cup ∖ setminus ∅ emptyset
∧ wedge ∨ vee ¬ neg ∀ forall ∃ exists ∄ nexists ⊢ vdash ⊨ models ⊥ bot ⊤ top ∴ therefore ∵ because ∣ mid ∥ parallel ∦ nparallel
→ to ← leftarrow ↔ leftrightarrow ⇒ Rightarrow ⇐ Leftarrow ⇔ Leftrightarrow ↦ mapsto ↑ uparrow ↓ downarrow ↪ hookrightarrow
⟶ longrightarrow ⟵ longleftarrow ⟷ longleftrightarrow ⟹ Longrightarrow ⟸ Longleftarrow ⟺ Longleftrightarrow ⇌ rightleftharpoons
∞ infty ∂ partial ∇ nabla ℏ hbar ℓ ell ℜ Re ℑ Im ℵ aleph ℘ wp ∠ angle △ triangle □ square ◊ lozenge ⋆ star † dagger ‡ ddagger
… ldots ⋯ cdots ⋮ vdots ⋱ ddots ′ prime ∑ sum ∏ prod ∐ coprod ∫ int ∬ iint ∭ iiint ∮ oint ∯ oiint ∰ oiiint
⋃ bigcup ⋂ bigcap ⋁ bigvee ⋀ bigwedge ⨁ bigoplus ⨂ bigotimes ⨀ bigodot ⨄ biguplus ⨆ bigsqcup ⨌ iiiint ⊎ uplus ⊔ sqcup ⊓ sqcap
⟨ langle ⟩ rangle ⌊ lfloor ⌋ rfloor ⌈ lceil ⌉ rceil ‖ | √ surd ∎ blacksquare ■ blacksquare ⊲ triangleleft ⊳ triangleright`;

const pairs = COMMANDS.trim().split(/\s+/);
export const SYMBOL_COMMANDS: ReadonlyMap<string, string> = new Map(
  pairs.flatMap((symbol, i) => (i % 2 ? [] : [[symbol, `\\${pairs[i + 1]}`] as const])),
);

export const LITERALS: ReadonlyMap<string, string> = new Map([
  ['\\', '\\backslash '], ['{', '\\{'], ['}', '\\}'], ['#', '\\#'], ['$', '\\$'], ['%', '\\%'], ['&', '\\&'],
  ['_', '\\_'], ['^', '\\hat{}'], ['~', '\\sim '], ['−', '-'], ['‐', '-'], ['–', '-'], ['∕', '/'], ['⁄', '/'],
  ['″', "''"], ['‴', "'''"], ['°', '^{\\circ}'], ['\u2003', '\\quad '], ['\u2002', '\\enspace '], ['\u2004', '\\;'],
  ['\u2005', '\\:'], ['\u2009', '\\,'], ['\u200A', ''], ['\u00A0', '~'],
]);

export const FUNCTIONS = new Set(
  ('arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min ' +
    'Pr sec sin sinh sup tan tanh').split(' '),
);

/** Functions whose subscript is set underneath. */
export const LIMIT_FUNCTIONS = new Set('det gcd inf lim liminf limsup max min Pr sup'.split(' '));

/** Combining marks: the command for one symbol and for a longer expression. */
export const ACCENTS: Readonly<Record<string, readonly [string, string]>> = {
  '\u0300': ['grave', 'grave'], '\u0301': ['acute', 'acute'], '\u0302': ['hat', 'widehat'], '\u0303': ['tilde', 'widetilde'],
  '\u0304': ['bar', 'overline'], '\u0305': ['bar', 'overline'], '\u0306': ['breve', 'breve'], '\u0307': ['dot', 'dot'],
  '\u0308': ['ddot', 'ddot'], '\u030A': ['mathring', 'mathring'], '\u030C': ['check', 'widecheck'],
  '\u20D6': ['overleftarrow', 'overleftarrow'], '\u20D7': ['vec', 'overrightarrow'], '\u20DB': ['dddot', 'dddot'],
  '\u20E1': ['overleftrightarrow', 'overleftrightarrow'],
};
