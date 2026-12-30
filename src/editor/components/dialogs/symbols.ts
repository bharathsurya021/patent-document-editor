interface SymbolGroup {
  name: string;
  /** Character and the name screen readers and tooltips use. */
  symbols: ReadonlyArray<readonly [symbol: string, name: string]>;
}

export const SYMBOL_GROUPS: readonly SymbolGroup[] = [
  {
    name: 'Text and references',
    symbols: [
      ['§', 'Section'], ['¶', 'Paragraph'], ['†', 'Dagger'], ['‡', 'Double dagger'],
      ['•', 'Bullet'], ['…', 'Ellipsis'], ['–', 'En dash'], ['—', 'Em dash'],
      ['©', 'Copyright'], ['®', 'Registered'], ['™', 'Trademark'], ['№', 'Numero'],
      ['€', 'Euro'], ['£', 'Pound'], ['¥', 'Yen'], ['₹', 'Rupee'],
    ],
  },
  {
    name: 'Math and units',
    symbols: [
      ['±', 'Plus or minus'], ['×', 'Multiply'], ['÷', 'Divide'], ['·', 'Middle dot'],
      ['=', 'Equals'], ['≠', 'Not equal'], ['≈', 'Approximately equal'], ['≡', 'Identical'],
      ['≤', 'Less than or equal'], ['≥', 'Greater than or equal'], ['∞', 'Infinity'], ['√', 'Square root'],
      ['∑', 'Sum'], ['∫', 'Integral'], ['∂', 'Partial differential'], ['∈', 'Element of'],
      ['°', 'Degree'], ['µ', 'Micro'], ['Å', 'Angstrom'], ['′', 'Prime'],
      ['″', 'Double prime'], ['‰', 'Per mille'], ['½', 'One half'], ['¼', 'One quarter'],
    ],
  },
  {
    name: 'Greek',
    symbols: [
      ['α', 'Alpha'], ['β', 'Beta'], ['γ', 'Gamma'], ['δ', 'Delta'],
      ['ε', 'Epsilon'], ['ζ', 'Zeta'], ['η', 'Eta'], ['θ', 'Theta'],
      ['κ', 'Kappa'], ['λ', 'Lambda'], ['μ', 'Mu'], ['ν', 'Nu'],
      ['ξ', 'Xi'], ['π', 'Pi'], ['ρ', 'Rho'], ['σ', 'Sigma'],
      ['τ', 'Tau'], ['φ', 'Phi'], ['χ', 'Chi'], ['ψ', 'Psi'],
      ['ω', 'Omega'], ['Γ', 'Capital gamma'], ['Δ', 'Capital delta'], ['Θ', 'Capital theta'],
      ['Λ', 'Capital lambda'], ['Σ', 'Capital sigma'], ['Φ', 'Capital phi'], ['Ω', 'Capital omega'],
    ],
  },
  {
    name: 'Arrows',
    symbols: [
      ['←', 'Left arrow'], ['→', 'Right arrow'], ['↑', 'Up arrow'], ['↓', 'Down arrow'],
      ['↔', 'Left right arrow'], ['⇐', 'Left double arrow'], ['⇒', 'Right double arrow'], ['⇔', 'Left right double arrow'],
    ],
  },
];
