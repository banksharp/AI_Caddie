import { memo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { colors, ui } from './theme';

/**
 * Shown when the hole's green was guessed from the course map (greens mapped, holes not).
 * Distances already use it; "Use this green" saves it for this hole, "Pick another" lets
 * the golfer tap the right one.
 */
function MapGreenBar({ holeNumber, onSave, onPickAnother }) {
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={ui.card}>
      <Text style={s.title}>Green for hole {holeNumber} picked from the map</Text>
      <Text style={s.hint}>{"It's the nearest mapped green. Save it if it's right, so it's used every time you play here."}</Text>
      <View style={s.buttons}>
        <TouchableOpacity style={[ui.btnSecondary, s.flex]} onPress={onPickAnother} disabled={saving}>
          <Text style={ui.btnSecondaryText}>Pick another</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[ui.btn, s.flex]} onPress={save} disabled={saving}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={ui.btnText}>Use this green</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default memo(MapGreenBar);

const s = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 4 },
  hint: { fontSize: 13, color: colors.muted, marginBottom: 12 },
  buttons: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
