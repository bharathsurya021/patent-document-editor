import type { JSONContent } from '@/editor/types';

const text = (value: string, ...marks: string[]): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const h = (level: number, value: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [text(value)],
});
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const numbered = { numStyle: 'decimal', prefix: '[', suffix: ']', pad: 4 };
const cell = (type: string, value: string): JSONContent => ({ type, content: [p(text(value))] });
const row = (type: string, ...values: string[]): JSONContent => ({
  type: 'tableRow',
  content: values.map((value) => cell(type, value)),
});

export const sampleDocument: JSONContent = {
  type: 'doc',
  content: [
    h(1, 'Self-regulating irrigation valve'),
    p(
      text('A working draft that shows '),
      text('structured numbering', 'bold'),
      text(', tables, formulas and reviewable AI edits. Select any passage and ask the assistant to revise it.'),
    ),
    h(2, 'Background'),
    {
      type: 'orderedList',
      attrs: numbered,
      content: [
        li(p(text('Conventional irrigation systems basically rely on fixed timers, which in many cases deliver water regardless of the actual moisture content of the soil.'))),
        li(p(text('Sensor-driven controllers address this problem, but they require a power supply at every valve and are therefore costly to install across large fields.'))),
        li(p(text('There is a need for a valve that responds to soil moisture '), text('without external power', 'italic'), text('.'))),
      ],
    },
    h(2, 'Summary'),
    {
      type: 'orderedList',
      attrs: { ...numbered, continued: true },
      content: [
        li(
          p(text('The valve comprises:')),
          {
            type: 'orderedList',
            attrs: { numStyle: 'lower-alpha', prefix: '(', suffix: ')' },
            content: [
              li(p(text('a housing having an inlet and an outlet;'))),
              li(p(text('a hydrogel element that swells as it absorbs water; and'))),
              li(p(text('a diaphragm that closes the inlet when the element swells.'))),
            ],
          },
        ),
        li(
          p(
            text('Flow through the open valve follows '),
            { type: 'inlineMath', attrs: { latex: 'Q = C_d A \\sqrt{2 \\Delta p / \\rho}' } },
            text(', where the discharge coefficient depends on the diaphragm position.'),
          ),
        ),
      ],
    },
    { type: 'blockMath', attrs: { latex: '\\theta(t) = \\theta_0 + \\int_0^t \\frac{q(\\tau)}{V}\\, d\\tau' } },
    h(2, 'Test results'),
    {
      type: 'table',
      content: [
        row('tableHeader', 'Soil', 'Closing moisture', 'Water saved'),
        row('tableCell', 'Sandy loam', '22%', '31%'),
        row('tableCell', 'Clay', '34%', '18%'),
      ],
    },
    p(text('Figures in this sample are illustrative.')),
  ],
};
