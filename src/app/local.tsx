
import { StyleSheet, Text, View } from 'react-native';

export default function LocalScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>NOVA / LOCAL</Text>
      <Text style={styles.title}>Your everyday safety.</Text>
      <Text style={styles.description}>
        Stay connected throughout every journey.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090D1A',
    padding: 28,
    justifyContent: 'center',
  },
  label: {
    color: '#A99AFF',
    letterSpacing: 3,
    marginBottom: 20,
  },
  title: {
    color: 'white',
    fontSize: 32,
    fontWeight: 'bold',
  },
  description: {
    color: '#9299AD',
    fontSize: 16,
    marginTop: 14,
  },
});
