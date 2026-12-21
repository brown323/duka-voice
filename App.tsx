import { StatusBar } from 'expo-status-bar';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import * as SQLite from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type Sale = {
  id: number;
  item: string;
  quantity: number;
  amount: number;
  created_at: string;
};

const db = SQLite.openDatabaseSync('duka-voice.db');

function todayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseSpokenSale(text: string) {
  const normalized = text.toLowerCase().trim();
  const wordNumbers: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, moja: 1, mbili: 2, tatu: 3, nne: 4,
    tano: 5, sita: 6, saba: 7, nane: 8, tisa: 9, kumi: 10,
  };

  const numbers = normalized.match(/\d+(?:[,.]\d+)?/g)?.map((value) =>
    Number(value.replace(',', '.'))
  ) ?? [];

  let quantity = numbers[0] ?? 1;
  let amount = numbers.length > 1 ? numbers[numbers.length - 1] : 0;

  for (const [word, value] of Object.entries(wordNumbers)) {
    const wordPattern = new RegExp(`\\b${word}\\b`);
    if (wordPattern.test(normalized) && quantity === (numbers[0] ?? 1)) {
      quantity = value;
      break;
    }
  }

  const separators = /\b(?:for|at|kwa|bei ya)\b/i;
  const parts = normalized.split(separators);
  let item = normalized;
  if (parts.length > 1) {
    item = parts[0];
  }

  item = item
    .replace(/\b(sold|liuza|uza|pieces?|of|vipande vya)\b/gi, '')
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano|sita|saba|nane|tisa|kumi|\d+(?:[,.]\d+)?)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!item) item = 'Unknown item';
  return { item: item.charAt(0).toUpperCase() + item.slice(1), quantity, amount };
}

export default function App() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [transcript, setTranscript] = useState('');
  const [recognizing, setRecognizing] = useState(false);
  const [manualItem, setManualItem] = useState('');
  const [manualQuantity, setManualQuantity] = useState('1');
  const [manualAmount, setManualAmount] = useState('');

  useSpeechRecognitionEvent('start', () => setRecognizing(true));
  useSpeechRecognitionEvent('end', () => setRecognizing(false));
  useSpeechRecognitionEvent('result', (event) => {
    const text = event.results[0]?.transcript;
    if (text) setTranscript(text);
  });
  useSpeechRecognitionEvent('error', (event) => {
    setRecognizing(false);
    Alert.alert('Voice could not start', event.message ?? event.error);
  });

  useEffect(() => {
    db.execSync(`
      CREATE TABLE IF NOT EXISTS sales (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        amount REAL NOT NOT,
        created_at TEXT NOT NULL
      );
    `.replace('REAL NOT NOT', 'REAL NOT NULL'));
    refreshSales();
  }, []);

  function refreshSales() {
    const rows = db.getAllSync<Sale>(
      `SELECT * FROM sales WHERE created_at LIKE ? ORDER BY id DESC`,
      `${todayKey()}%`,
    );
    setSales(rows);
  }

  const total = useMemo(
    () => sales.reduce((sum, sale) => sum + sale.amount, 0),
    [sales],
  );

  function addSale(item: string, quantity: number, amount: number) {
    const cleanItem = item.trim();
    if (!cleanItem || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(amount) || amount < 0) {
      Alert.alert('Check the sale', 'Add an item, quantity and amount.');
      return;
    }
    db.runSync(
      'INSERT INTO sales (item, quantity, amount, created_at) VALUES (?, ?, ?, ?)',
      cleanItem,
      quantity,
      amount,
      new Date().toISOString(),
    );
    setTranscript('');
    setManualItem('');
    setManualQuantity('1');
    setManualAmount('');
    refreshSales();
  }

  async function startListening() {
    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!result.granted) {
      Alert.alert('Microphone needed', 'Allow microphone and speech recognition to record a sale.');
      return;
    }
    const lang = /sw/i.test(Intl.Locale?.toString?.() ?? '') ? 'sw-KE' : 'en-US';
    ExpoSpeechRecognitionModule.start({
      lang,
      interimResults: true,
      continuous: false,
    });
  }

  function useTranscript() {
    if (!transcript.trim()) {
      Alert.alert('No transcript', 'Tap the microphone and say the sale.');
      return;
    }
    const parsed = parseSpokenSale(transcript);
    addSale(parsed.item, parsed.quantity, parsed.amount);
  }

  return (
    <View style={styles.page}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>Duka Voice</Text>
            <Text style={styles.date}>Today · {todayKey()}</Text>
          </View>
          <View style={styles.offlineBadge}>
            <View style={styles.offlineDot} />
            <Text style={styles.offlineText}>Offline</Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Today’s sales</Text>
          <Text style={styles.summaryAmount}>KSh {total.toLocaleString('en-KE')}</Text>
          <Text style={styles.summaryCount}>{sales.length} sale{sales.length === 1 ? '' : 's'} recorded</Text>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.voiceButton,
            recognizing && styles.voiceButtonActive,
            pressed && styles.pressed,
          ]}
          onPress={recognizing ? () => ExpoSpeechRecognitionModule.stop() : startListening}
        >
          <View style={styles.micCircle}>
            <Text style={styles.micIcon}>{recognizing ? '■' : '🎙'}</Text>
          </View>
          <Text style={styles.voiceTitle}>{recognizing ? 'Listening…' : 'Tap to record sale'}</Text>
          <Text style={styles.voiceHint}>Try “Sold 3 bread for 150” or “Uza mikate 3 kwa 150”</Text>
        </Pressable>

        {transcript ? (
          <View style={styles.transcriptCard}>
            <Text style={styles.sectionLabel}>HEARD</Text>
            <Text style={styles.transcriptText}>“{transcript}”</Text>
            <Pressable style={styles.primaryButton} onPress={useTranscript}>
              <Text style={styles.primaryButtonText}>Save this sale</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.manualCard}>
          <Text style={styles.sectionTitle}>Add manually</Text>
          <TextInput
            style={styles.input}
            placeholder="Item, e.g. Bread"
            value={manualItem}
            onChangeText={setManualItem}
            placeholderTextColor="#94A3B8"
          />
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, styles.shortInput]}
              placeholder="Qty"
              keyboardType="number-pad"
              value={manualQuantity}
              onChangeText={setManualQuantity}
              placeholderTextColor="#94A3B8"
            />
            <TextInput
              style={[styles.input, styles.amountInput]}
              placeholder="Amount KSh"
              keyboardType="decimal-pad"
              value={manualAmount}
              onChangeText={setManualAmount}
              placeholderTextColor="#94A3B8"
            />
          </View>
          <Pressable
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
            onPress={() =>
              addSale(manualItem, Number(manualQuantity), Number(manualAmount))
            }
          >
            <Text style={styles.secondaryButtonText}>Save sale</Text>
          </Pressable>
        </View>

        <View style={styles.recentHeader}>
          <Text style={styles.sectionTitle}>Recent sales</Text>
          <Text style={styles.saleCount}>{sales.length} today</Text>
        </View>

        {sales.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>No sales yet today</Text>
            <Text style={styles.emptyHint}>Your recorded sales will appear here.</Text>
          </View>
        ) : (
          sales.map((sale) => (
            <View key={sale.id} style={styles.saleRow}>
              <View style={styles.saleIcon}>
                <Text style={styles.saleIconText}>{sale.item.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.saleDetails}>
                <Text style={styles.saleItem}>{sale.item}</Text>
                <Text style={styles.saleMeta}>Qty {sale.quantity}</Text>
              </View>
              <Text style={styles.saleAmount}>KSh {sale.amount.toLocaleString('en-KE')}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F5F7FB' },
  scroll: { paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 58 : 36, paddingBottom: 40 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  brand: { color: '#102A43', fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  date: { color: '#627D98', fontSize: 13, marginTop: 3 },
  offlineBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E8F8EF', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7 },
  offlineDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#27AE60', marginRight: 6 },
  offlineText: { color: '#217A49', fontWeight: '700', fontSize: 12 },
  summaryCard: { backgroundColor: '#12372A', borderRadius: 18, padding: 20, marginBottom: 14 },
  summaryLabel: { color: '#CBE5D9', fontSize: 14, fontWeight: '600' },
  summaryAmount: { color: '#FFFFFF', fontSize: 34, fontWeight: '800', marginTop: 4 },
  summaryCount: { color: '#A9CABC', fontSize: 13, marginTop: 4 },
  voiceButton: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E1E8EF', paddingVertical: 22, marginBottom: 14 },
  voiceButtonActive: { borderColor: '#27AE60', backgroundColor: '#F0FBF5' },
  pressed: { opacity: 0.75 },
  micCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#27AE60', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  micIcon: { color: '#FFFFFF', fontSize: 24, fontWeight: '800' },
  voiceTitle: { color: '#102A43', fontSize: 17, fontWeight: '800' },
  voiceHint: { color: '#829AB1', fontSize: 12, marginTop: 5, textAlign: 'center', paddingHorizontal: 16 },
  transcriptCard: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#DDE7F0', padding: 16, marginBottom: 14 },
  sectionLabel: { color: '#7B8DA0', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  transcriptText: { color: '#243B53', fontSize: 16, marginVertical: 10 },
  primaryButton: { backgroundColor: '#27AE60', borderRadius: 10, alignItems: 'center', paddingVertical: 13 },
  primaryButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  manualCard: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E1E8EF', padding: 16, marginBottom: 20 },
  sectionTitle: { color: '#102A43', fontSize: 16, fontWeight: '800' },
  input: { backgroundColor: '#F7F9FC', borderWidth: 1, borderColor: '#D9E2EC', borderRadius: 10, color: '#102A43', height: 48, paddingHorizontal: 12, marginTop: 12 },
  inputRow: { flexDirection: 'row', gap: 10 },
  shortInput: { flex: 0.38 },
  amountInput: { flex: 0.62 },
  secondaryButton: { borderWidth: 1, borderColor: '#27AE60', borderRadius: 10, alignItems: 'center', paddingVertical: 12, marginTop: 12 },
  secondaryButtonText: { color: '#217A49', fontWeight: '800' },
  recentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  saleCount: { color: '#829AB1', fontSize: 12 },
  emptyState: { borderRadius: 14, borderWidth: 1, borderColor: '#E1E8EF', borderStyle: 'dashed', alignItems: 'center', paddingVertical: 24 },
  emptyText: { color: '#486581', fontWeight: '700' },
  emptyHint: { color: '#829AB1', fontSize: 12, marginTop: 4 },
  saleRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#EDF2F7' },
  saleIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#E8F8EF', alignItems: 'center', justifyContent: 'center' },
  saleIconText: { color: '#217A49', fontWeight: '800' },
  saleDetails: { flex: 1, marginLeft: 10 },
  saleItem: { color: '#243B53', fontWeight: '800', fontSize: 14 },
  saleMeta: { color: '#829AB1', fontSize: 12, marginTop: 2 },
  saleAmount: { color: '#102A43', fontWeight: '800', fontSize: 14 },
});
