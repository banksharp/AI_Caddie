import { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { colors, ui } from './theme';

const isPoint = (p) => Array.isArray(p) && p.length === 2;

/**
 * Test location (development builds only): jump to a spot on this hole, as if standing there.
 * Long-pressing the map does the same for any spot.
 */
function TestLocationBar({ hole, onGo }) {
  const tee = isPoint(hole?.tee) ? hole.tee : null;
  const green = isPoint(hole?.green?.center) ? hole.green.center : null;
  const fairway = tee && green ? [(tee[0] + green[0]) / 2, (tee[1] + green[1]) / 2] : null;
  const spots = [
    ['Tee', tee],
    ['Fairway', fairway],
    ['Green', green],
  ];

  return (
    <View style={[ui.card, s.card]}>
      <Text style={s.title}>Test location is on</Text>
      <Text style={s.hint}>Long-press the map to stand anywhere, or jump to:</Text>
      {!tee && (
        <Text style={s.missing}>
          {green
            ? 'No tee on the course map for this hole, so only Green is available.'
            : "This hole isn't on the course map yet. Long-press the map where you want to stand."}
        </Text>
      )}
      <View style={s.buttons}>
        {spots.map(([label, point]) => (
          <TouchableOpacity
            key={label}
            style={[ui.btnSecondary, s.flex, !point && s.off]}
            onPress={() => onGo(point)}
            disabled={!point}
            accessibilityLabel={`Go to ${label.toLowerCase()}`}
          >
            <Text style={ui.btnSecondaryText}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

export default memo(TestLocationBar);

const s = StyleSheet.create({
  card: { borderWidth: 2, borderColor: colors.warn, borderStyle: 'dashed' },
  title: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 },
  hint: { fontSize: 13, color: colors.muted, marginBottom: 12 },
  missing: { fontSize: 13, color: colors.text, marginBottom: 12, fontStyle: 'italic' },
  buttons: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  off: { opacity: 0.4 },
});
