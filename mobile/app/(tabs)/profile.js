import { useState, useCallback, useRef, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert,
  TextInput, Modal, ActivityIndicator, ScrollView, Linking, RefreshControl, AppState, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as api from '../../src/api';
import { useAuth } from '../../src/AuthContext';
import { useSubscription } from '../../src/SubscriptionContext';
import { PaywallScreen } from '../../src/PaywallScreen';
import { useTournamentMode } from '../../src/settings';
import { useTestLocation } from '../../src/location/testLocation';

export default function ProfileScreen() {
  const { signOut } = useAuth();
  const router = useRouter();
  const { applySubscription } = useSubscription();
  const [tournamentMode, setTournamentMode] = useTournamentMode();
  const testLoc = useTestLocation();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [passwordModal, setPasswordModal] = useState(false);
  const [paywallModal, setPaywallModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const hasLoadedRef = useRef(false);
  const managingSubscriptionRef = useRef(false);

  /**
   * Show the stored profile immediately, then confirm the subscription with Apple in the
   * background and update the card if anything changed (e.g. canceled in Settings).
   * Apple is asked on every visit when there is an Apple subscription that the database still
   * shows as active, so the status is as current as before without blocking the screen.
   */
  const loadProfile = useCallback(
    async () => {
      if (!hasLoadedRef.current) setLoading(true);
      let data;
      try {
        data = await api.getProfile();
      } catch (err) {
        Alert.alert('Error', err.message);
        setLoading(false);
        return;
      }
      hasLoadedRef.current = true;
      setProfile(data);
      applySubscription(data);
      setLoading(false);

      if (!data.has_apple_subscription || !data.subscription_active) return;

      setSyncing(true);
      try {
        const result = await api.syncSubscription();
        if (result?.ok) {
          const updated = {
            ...data,
            subscription_active: result.subscription_active,
            subscription_expires_at: result.subscription_expires_at,
            subscription_will_renew: result.subscription_will_renew,
          };
          setProfile(updated);
          applySubscription(updated);
        }
      } catch {
        // Keep showing the stored status; the next visit retries.
      } finally {
        setSyncing(false);
      }
    },
    [applySubscription],
  );

  // Coming back from the App Store subscription page: re-check with Apple right away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && managingSubscriptionRef.current) {
        managingSubscriptionRef.current = false;
        loadProfile();
      }
    });
    return () => sub.remove();
  }, [loadProfile]);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile]),
  );

  async function onPullRefresh() {
    setRefreshing(true);
    try {
      await loadProfile();
    } finally {
      setRefreshing(false);
    }
  }

  async function handleChangePassword() {
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Fill in all fields');
      return;
    }
    if (newPassword.length < 6) {
      Alert.alert('Error', 'New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New passwords do not match');
      return;
    }
    setChanging(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      Alert.alert('Success', 'Password updated');
      setPasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setChanging(false);
    }
  }

  function confirmDeleteAccount() {
    Alert.alert(
      'Delete Account',
      'This will permanently delete your account, all rounds, and club data. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await api.deleteAccount();
              await signOut();
              router.replace('/login');
            } catch (err) {
              Alert.alert('Error', err.message);
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  }

  function openManageSubscriptions() {
    managingSubscriptionRef.current = true;
    Linking.openURL('https://apps.apple.com/account/subscriptions').catch(() => {
      Alert.alert(
        'Manage Subscription',
        'Open Settings → Apple ID → Subscriptions to manage or cancel your Club Sense subscription.',
      );
    });
  }

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color="#2D6A4F" accessibilityLabel="Loading" />
      </View>
    );
  }

  const subscriptionActive = profile?.subscription_active ?? false;
  const willRenew = profile?.subscription_will_renew !== false;
  const expiresAt = profile?.subscription_expires_at
    ? new Date(profile.subscription_expires_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
    : null;

  return (
    <ScrollView
      style={s.container}
      contentContainerStyle={s.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} tintColor="#2D6A4F" />
      }
    >
      <View style={s.card}>
        <Text style={s.cardTitle}>Account</Text>
        <View style={s.row}>
          <Ionicons name="person-outline" size={20} color="#2D6A4F" />
          <Text style={s.label}>Name</Text>
        </View>
        <Text style={s.value}>{[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || '-'}</Text>
        <View style={[s.row, { marginTop: 12 }]}>
          <Ionicons name="mail-outline" size={20} color="#2D6A4F" />
          <Text style={s.label}>Email</Text>
        </View>
        <Text style={s.value}>{profile?.email ?? '-'}</Text>
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Subscription</Text>
        {syncing && (
          <View style={s.syncRow}>
            <ActivityIndicator size="small" color="#6B7280" />
            <Text style={s.syncText}>Checking with Apple…</Text>
          </View>
        )}
        {subscriptionActive && !willRenew ? (
          <>
            <View style={s.badgeCanceled}>
              <Ionicons name="time-outline" size={20} color="#B45309" />
              <Text style={s.badgeTextCanceled}>Canceled</Text>
            </View>
            <Text style={s.subText}>
              Your subscription is canceled. You still have access until {expiresAt ?? 'the end of your billing period'}.
            </Text>
            <Text style={s.hint}>{"You won't be charged again. Manage in Settings → Subscriptions."}</Text>
            <TouchableOpacity style={s.manageBtn} onPress={openManageSubscriptions}>
              <Ionicons name="settings-outline" size={18} color="#2D6A4F" />
              <Text style={s.manageBtnText}>Open subscription settings</Text>
            </TouchableOpacity>
          </>
        ) : subscriptionActive ? (
          <>
            <View style={s.badge}>
              <Ionicons name="checkmark-circle" size={20} color="#2D6A4F" />
              <Text style={s.badgeText}>Active</Text>
            </View>
            <Text style={s.subText}>Renews or expires: {expiresAt}</Text>
            <Text style={s.hint}>Manage or cancel in your device Settings → Subscriptions.</Text>
            <TouchableOpacity style={s.manageBtn} onPress={openManageSubscriptions}>
              <Ionicons name="settings-outline" size={18} color="#2D6A4F" />
              <Text style={s.manageBtnText}>Open subscription settings</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={s.badgeInactive}>
              <Ionicons name="close-circle-outline" size={20} color="#6B7280" />
              <Text style={s.badgeTextInactive}>No active subscription</Text>
            </View>
            <Text style={s.hint}>Subscribe to use AI recommendations and save club distances.</Text>
            <TouchableOpacity style={s.subscribeBtn} onPress={() => setPaywallModal(true)}>
              <Ionicons name="card-outline" size={20} color="#fff" />
              <Text style={s.btnText}>Subscribe or restore</Text>
            </TouchableOpacity>
          </>
        )}
        {subscriptionActive && (
          <TouchableOpacity style={s.restoreLink} onPress={() => setPaywallModal(true)}>
            <Text style={s.restoreLinkText}>Restore purchases</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>On the course</Text>
        <View style={s.switchRow}>
          <Ionicons name="trophy-outline" size={20} color="#2D6A4F" />
          <Text style={s.switchLabel}>Tournament mode</Text>
          <Switch
            value={tournamentMode}
            onValueChange={setTournamentMode}
            trackColor={{ true: '#2D6A4F' }}
            accessibilityLabel="Tournament mode"
          />
        </View>
        <Text style={s.hint}>Hides Ask Club Sense during rounds so only distances show, for competitions.</Text>
        {/* Development builds only: testLoc.available is false in App Store builds. */}
        {testLoc.available && (
          <>
            <View style={[s.switchRow, { marginTop: 16 }]}>
              <Ionicons name="navigate-outline" size={20} color="#B45309" />
              <Text style={s.switchLabel}>Test location</Text>
              <Switch
                value={testLoc.active}
                onValueChange={testLoc.setEnabled}
                trackColor={{ true: '#B45309' }}
                accessibilityLabel="Test location"
              />
            </View>
            <Text style={s.hint}>
              Development builds only. Lets you pretend to be on a course: in a round, long-press the map or use
              Tee / Fairway / Green to choose where you are standing.
            </Text>
          </>
        )}
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Password</Text>
        <TouchableOpacity style={s.btn} onPress={() => setPasswordModal(true)}>
          <Ionicons name="key-outline" size={20} color="#fff" />
          <Text style={s.btnText}>Change password</Text>
        </TouchableOpacity>
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Account</Text>
        <Text style={s.hint}>Permanently delete your account and all associated data.</Text>
        <TouchableOpacity style={s.deleteBtn} onPress={confirmDeleteAccount} disabled={deleting}>
          <Ionicons name="trash-outline" size={20} color="#fff" />
          <Text style={s.btnText}>{deleting ? 'Deleting...' : 'Delete Account'}</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={paywallModal} animationType="slide">
        <View style={s.paywallModalWrap}>
          <TouchableOpacity style={s.closePaywallBtn} onPress={() => setPaywallModal(false)}>
            <Text style={s.closePaywallText}>Close</Text>
          </TouchableOpacity>
          <PaywallScreen
            onSubscribed={() => {
              setPaywallModal(false);
              loadProfile();
            }}
          />
        </View>
      </Modal>

      <Modal visible={passwordModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Change password</Text>
            <TextInput
              style={s.input}
              placeholder="Current password"
              placeholderTextColor="#8BA89A"
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
            />
            <TextInput
              style={s.input}
              placeholder="New password"
              placeholderTextColor="#8BA89A"
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
            />
            <TextInput
              style={s.input}
              placeholder="Confirm new password"
              placeholderTextColor="#8BA89A"
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
            />
            <View style={s.modalRow}>
              <TouchableOpacity style={s.cancelBtn} onPress={() => { setPasswordModal(false); setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); }}>
                <Text style={s.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.submitBtn} onPress={handleChangePassword} disabled={changing}>
                <Text style={s.btnText}>{changing ? 'Updating...' : 'Update'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, backgroundColor: '#F0F7F4', justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1, backgroundColor: '#F0F7F4' },
  // Centered column so cards don't stretch across an iPad screen.
  content: { padding: 16, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 8, elevation: 3 },
  cardTitle: { fontSize: 18, fontWeight: '700', color: '#1B4332', marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  label: { fontSize: 14, color: '#6B7280', fontWeight: '600' },
  value: { fontSize: 16, color: '#1B4332', fontWeight: '500' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F0F7F4', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, alignSelf: 'flex-start', marginBottom: 8 },
  badgeText: { fontSize: 15, fontWeight: '700', color: '#2D6A4F' },
  badgeCanceled: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF3C7', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, alignSelf: 'flex-start', marginBottom: 8 },
  badgeTextCanceled: { fontSize: 15, fontWeight: '700', color: '#B45309' },
  badgeInactive: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F3F4F6', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, alignSelf: 'flex-start', marginBottom: 8 },
  badgeTextInactive: { fontSize: 15, fontWeight: '600', color: '#6B7280' },
  subText: { fontSize: 14, color: '#374151', marginBottom: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  switchLabel: { flex: 1, fontSize: 16, color: '#1B4332', fontWeight: '600' },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  syncText: { fontSize: 13, color: '#6B7280' },
  hint: { fontSize: 13, color: '#6B7280', lineHeight: 18 },
  manageBtn: { marginTop: 10, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 },
  manageBtnText: { fontSize: 14, fontWeight: '600', color: '#2D6A4F' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#2D6A4F', borderRadius: 10, padding: 14 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  subscribeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#2D6A4F', borderRadius: 10, padding: 14, marginTop: 12 },
  restoreLink: { marginTop: 10 },
  restoreLinkText: { fontSize: 14, color: '#2D6A4F', fontWeight: '600' },
  paywallModalWrap: { flex: 1, backgroundColor: '#F0F7F4' },
  closePaywallBtn: { padding: 16, paddingTop: 48, alignSelf: 'flex-end' },
  closePaywallText: { fontSize: 16, color: '#2D6A4F', fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: '#fff', borderRadius: 14, padding: 24 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#1B4332', marginBottom: 16 },
  input: { backgroundColor: '#F0F7F4', borderRadius: 10, padding: 14, fontSize: 15, color: '#1B4332', marginBottom: 12 },
  modalRow: { flexDirection: 'row', gap: 12, marginTop: 8 },
  cancelBtn: { flex: 1, padding: 14, borderRadius: 10, backgroundColor: '#F3F4F6', alignItems: 'center' },
  cancelBtnText: { fontSize: 15, fontWeight: '600', color: '#374151' },
  submitBtn: { flex: 1, padding: 14, borderRadius: 10, backgroundColor: '#2D6A4F', alignItems: 'center' },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#DC2626', borderRadius: 10, padding: 14, marginTop: 12 },
});
