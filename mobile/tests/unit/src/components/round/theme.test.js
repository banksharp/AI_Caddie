import { colors, ui, formatVsPar, ordinal } from '../../../../../src/components/round/theme';

it('formatVsPar', () => {
  expect([null, undefined, 0, 2, -1].map(formatVsPar)).toEqual(['-', '-', 'E', '+2', '-1']);
});

it('ordinal', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'],
  );
});

it('exports the shared palette and styles', () => {
  expect(colors.primary).toBe('#2D6A4F');
  expect(ui.card).toBeTruthy();
});
