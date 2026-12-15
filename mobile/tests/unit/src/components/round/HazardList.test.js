import { render, screen } from '@testing-library/react-native';
import HazardList, { hazardText } from '../../../../../src/components/round/HazardList';

describe('hazardText', () => {
  it('in play: reach and optional carry', () => {
    expect(hazardText({ kind: 'water', side: 'center', inPlay: true, reachYds: 180, carryYds: 210 })).toBe('Water · in line · 180 to reach / 210 to carry');
    expect(hazardText({ kind: 'bunker', side: 'left', inPlay: true, reachYds: 150, carryYds: null })).toBe('Bunker · left · 150 to reach');
  });

  it('not in play (or no reach): distance away when known; unknown kinds are "Hazard"', () => {
    expect(hazardText({ kind: 'ob', side: 'right', inPlay: false, distanceYds: 40 })).toBe('OB · right · 40 away');
    expect(hazardText({ kind: 'lava', side: 'left', inPlay: true, reachYds: null, distanceYds: null })).toBe('Hazard · left');
  });
});

it('renders nothing without hazards', () => {
  expect(render(<HazardList hazards={[]} />).toJSON()).toBeNull();
  expect(render(<HazardList />).toJSON()).toBeNull();
});

it('lists each hazard', () => {
  render(<HazardList hazards={[
    { id: 'a', kind: 'lateral_water', side: 'left', inPlay: true, reachYds: 100 },
    { kind: 'mystery', side: 'right', inPlay: false, distanceYds: 30 },
  ]} />);
  expect(screen.getByText('Hazards')).toBeTruthy();
  expect(screen.getByText('Lateral water · left · 100 to reach')).toBeTruthy();
  expect(screen.getByText('Hazard · right · 30 away')).toBeTruthy();
});
