import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      <View style={styles.top}>
        <Text style={styles.logo}>NOVA</Text>
        <Text style={styles.tagline}>YOUR JOURNEY. YOUR SAFETY.</Text>
      </View>

      <View style={styles.hero}>
        <View style={styles.orb}>
          <Text style={styles.orbIcon}>✦</Text>
        </View>

        <Text style={styles.heading}>
          Explore freely.{"\n"}
          <Text style={styles.highlight}>Travel safely.</Text>
        </Text>

        <Text style={styles.description}>
          Your intelligent safety companion,
          wherever life takes you.
        </Text>
      </View>

      <View style={styles.bottom}>
        <Pressable
          style={styles.button}
          onPress={() => router.push('/modes')}
            >
          <Text style={styles.buttonText}>Get started →</Text>
        </Pressable>

        <Text style={styles.footer}>
          SAFETY THAT MOVES WITH YOU
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090D1A',
    paddingHorizontal: 28,
    paddingTop: 75,
    paddingBottom: 35,
  },
  top: {
    alignItems: 'center',
  },
  logo: {
    color: '#FFFFFF',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 7,
  },
  tagline: {
    color: '#858DA8',
    fontSize: 9,
    letterSpacing: 3,
    marginTop: 9,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  orb: {
    width: 145,
    height: 145,
    borderRadius: 100,
    backgroundColor: '#25204B',
    borderWidth: 1,
    borderColor: '#8270FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 48,
  },
  orbIcon: {
    color: '#B9ACFF',
    fontSize: 65,
  },
  heading: {
    color: '#FFFFFF',
    fontSize: 35,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 46,
  },
  highlight: {
    color: '#A99AFF',
  },
  description: {
    color: '#9299AD',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 24,
    marginTop: 20,
    maxWidth: 280,
  },
  bottom: {
    gap: 22,
    alignItems: 'center',
  },
  button: {
    backgroundColor: '#8270FF',
    width: '100%',
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  footer: {
    color: '#626B83',
    fontSize: 9,
    letterSpacing: 2,
  },
});
