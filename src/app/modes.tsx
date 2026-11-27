
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';

type Mode = 'LOCAL' | 'GLOBAL';
type Tab = 'Home' | 'Journeys' | 'Circle' | 'Assistant' | 'Profile';

export default function ModesScreen() {
  const [mode, setMode] = useState<Mode>('LOCAL');
  const [tab, setTab] = useState<Tab>('Home');

  const features = mode === 'LOCAL'
    ? [
        ['📍', 'Start a journey', 'Monitor your everyday travel'],
        ['🎙️', 'Voice assistant', 'Get help through voice'],
        ['👥', 'Trusted contacts', 'Stay connected with your people'],
        ['🛡️', 'Safety check-ins', 'Confirm safe arrival'],
        ['🏥', 'Nearby safe places', 'Find help around you'],
        ['📸', 'Quick Capture', 'Capture photos, video or audio'],
      ]
    : [
        ['✈️', 'Plan a trip', 'Prepare for your next journey'],
        ['🌍', 'Destination insights', 'Understand your destination'],
        ['🏨', 'Safe accommodation', 'Explore places to stay'],
        ['🎫', 'Travel documents', 'Keep important details handy'],
        ['🆘', 'Emergency assistance', 'Find local emergency resources'],
        ['📸', 'Quick Capture', 'Capture photos, video or audio'],
      ];

  const sections: Record<Tab, { title: string; subtitle: string }> = {
    Home: {
      title: mode === 'LOCAL'
        ? 'Your everyday safety.'
        : 'Explore the world safely.',
      subtitle: mode === 'LOCAL'
        ? 'Where are you heading today?'
        : 'Where would you like to travel next?',
    },
    Circle: {
      title: 'You are not alone.',
      subtitle: 'A community built around women supporting women.',
    },
    Journeys: {
      title: 'Your journeys.',
      subtitle: 'Your active and upcoming journeys will appear here.',
    },
    Assistant: {
      title: 'Meet your assistant.',
      subtitle: 'Your voice-first safety companion.',
    },
    Profile: {
      title: 'Your account.',
      subtitle: 'Manage your profile, trusted contacts and preferences.',
    },
  };

  const current = sections[tab];

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.logo}>NOVA</Text>
          <Text style={styles.tagline}>YOUR SAFETY COMPANION</Text>
        </View>
        <Text style={styles.bell}>♧</Text>
      </View>

      {/* LOCAL / GLOBAL switcher */}
      {tab === 'Home' && (
        <View style={styles.switcher}>
          {(['LOCAL', 'GLOBAL'] as Mode[]).map((item) => (
            <Pressable
              key={item}
              style={[
                styles.tab,
                mode === item && styles.activeTab,
              ]}
              onPress={() => setMode(item)}
            >
              <Text
                style={[
                  styles.tabText,
                  mode === item && styles.activeTabText,
                ]}
              >
                {item === 'LOCAL' ? '📍 ' : '🌍 '}{item}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.greeting}>
          {tab === 'Home'
            ? 'YOUR JOURNEY, YOUR CONTROL'
            : `NOVA / ${tab.toUpperCase()}`}
        </Text>

        <Text style={styles.heading}>{current.title}</Text>
        <Text style={styles.description}>{current.subtitle}</Text>

        {/* Home features */}
        {tab === 'Home' && (
          <View style={styles.featureList}>
            {features.map(([icon, title, subtitle]) => (
              <Pressable
                key={title}
                style={styles.featureCard}
                onPress={() => {
                  if (title === 'Quick Capture') {
                    router.push('/capture');
                  }
                }}
              >
                <Text style={styles.featureIcon}>{icon}</Text>

                <View style={{ flex: 1 }}>
                  <Text style={styles.featureTitle}>{title}</Text>
                  <Text style={styles.featureSubtitle}>{subtitle}</Text>
                </View>

                <Text style={styles.arrow}>›</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* NOVA Circle */}
        {tab === 'Circle' && (
          <View style={styles.featureList}>
            <View style={styles.circleWelcome}>
              <Text style={styles.circleEmoji}>💜</Text>

              <Text style={styles.featureTitle}>
                Welcome to NOVA Circle
              </Text>

              <Text style={styles.featureSubtitle}>
                A community where women connect, share experiences
                and support each other.
              </Text>
            </View>

            {[
              ['🌐', 'Community feed', 'Stories, updates and discussions'],
              ['💬', 'Group conversations', 'Connect with other women'],
              ['📍', 'Nearby community', 'Discover local safety updates'],
              ['🤝', 'Find travel companions', 'Connect with women travelling nearby'],
              ['🆘', 'Request community support', 'Reach out when you need help'],
            ].map(([icon, title, subtitle]) => (
              <Pressable key={title} style={styles.featureCard}>
                <Text style={styles.featureIcon}>{icon}</Text>

                <View style={{ flex: 1 }}>
                  <Text style={styles.featureTitle}>{title}</Text>
                  <Text style={styles.featureSubtitle}>{subtitle}</Text>
                </View>

                <Text style={styles.arrow}>›</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* Journeys */}
        {tab === 'Journeys' && (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderIcon}>🧭</Text>
            <Text style={styles.featureTitle}>No journeys yet</Text>
            <Text style={styles.featureSubtitle}>
              Your active and upcoming journeys will appear here.
            </Text>
          </View>
        )}

        {/* Voice assistant */}
        {tab === 'Assistant' && (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderIcon}>🎙️</Text>
            <Text style={styles.featureTitle}>NOVA Voice Assistant</Text>
            <Text style={styles.featureSubtitle}>
              Talk to NOVA for travel guidance and safety assistance.
              Voice integration comes next.
            </Text>
          </View>
        )}

        {/* Profile */}
        {tab === 'Profile' && (
          <View style={styles.featureList}>
            {[
              'Personal information',
              'Identity verification',
              'Trusted contacts',
              'Evidence vault',
              'Emergency preferences',
              'App settings',
            ].map((item) => (
              <Pressable key={item} style={styles.featureCard}>
                <Text style={styles.featureTitle}>{item}</Text>
                <Text style={styles.arrow}>›</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* SOS preview */}
        {tab === 'Home' && (
          <View style={styles.sos}>
            <Text style={styles.sosTitle}>🆘 EMERGENCY SOS</Text>
            <Text style={styles.sosSubtitle}>
              Emergency interface preview
            </Text>
          </View>
        )}

        <Text style={styles.footer}>
          SAFETY THAT MOVES WITH YOU
        </Text>
      </ScrollView>

      {/* Bottom navigation */}
      <View style={styles.bottomNav}>
        {([
          ['Home', '⌂'],
          ['Journeys', '⌖'],
          ['Circle', '♡'],
          ['Assistant', '◉'],
          ['Profile', '○'],
        ] as [Tab, string][]).map(([item, icon]) => (
          <Pressable
            key={item}
            style={styles.navItem}
            onPress={() => setTab(item)}
          >
            <Text
              style={[
                styles.navIcon,
                tab === item && styles.selected,
              ]}
            >
              {icon}
            </Text>

            <Text
              style={[
                styles.navText,
                tab === item && styles.selected,
              ]}
            >
              {item}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090D1A',
    paddingTop: 55,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
    marginBottom: 20,
  },
  logo: {
    color: 'white',
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: 5,
  },
  tagline: {
    color: '#858DA8',
    fontSize: 9,
    letterSpacing: 2,
    marginTop: 5,
  },
  bell: {
    color: 'white',
    fontSize: 26,
  },
  switcher: {
    flexDirection: 'row',
    backgroundColor: '#191E32',
    marginHorizontal: 22,
    padding: 5,
    borderRadius: 14,
    marginBottom: 25,
  },
  tab: {
    flex: 1,
    paddingVertical: 13,
    alignItems: 'center',
    borderRadius: 10,
  },
  activeTab: {
    backgroundColor: '#8270FF',
  },
  tabText: {
    color: '#AAB1C5',
    fontSize: 13,
    fontWeight: '700',
  },
  activeTabText: {
    color: 'white',
  },
  content: {
    flex: 1,
    paddingHorizontal: 22,
  },
  greeting: {
    color: '#A99AFF',
    fontSize: 10,
    letterSpacing: 2,
    marginBottom: 12,
  },
  heading: {
    color: 'white',
    fontSize: 26,
    fontWeight: '700',
  },
  description: {
    color: '#9299AD',
    fontSize: 14,
    marginTop: 10,
    marginBottom: 24,
  },
  featureList: {
    gap: 12,
  },
  featureCard: {
    backgroundColor: '#171D35',
    borderWidth: 1,
    borderColor: '#292F4A',
    borderRadius: 15,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  featureIcon: {
    fontSize: 25,
    marginRight: 15,
  },
  featureTitle: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
  featureSubtitle: {
    color: '#9299AD',
    fontSize: 11,
    marginTop: 5,
  },
  arrow: {
    color: '#A99AFF',
    fontSize: 24,
  },
  placeholder: {
    backgroundColor: '#171D35',
    borderRadius: 18,
    padding: 28,
    alignItems: 'center',
    marginTop: 15,
  },
  placeholderIcon: {
    fontSize: 42,
    marginBottom: 15,
  },
  circleWelcome: {
    backgroundColor: '#252044',
    borderWidth: 1,
    borderColor: '#51447D',
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    marginBottom: 12,
  },
  circleEmoji: {
    fontSize: 38,
    marginBottom: 12,
  },
  sos: {
    backgroundColor: '#38202E',
    borderWidth: 1,
    borderColor: '#744052',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    marginTop: 24,
  },
  sosTitle: {
    color: '#FFB4C2',
    fontWeight: '800',
    fontSize: 16,
  },
  sosSubtitle: {
    color: '#C99EAB',
    fontSize: 11,
    marginTop: 6,
  },
  footer: {
    color: '#626B83',
    fontSize: 9,
    letterSpacing: 2,
    textAlign: 'center',
    marginVertical: 22,
  },
  bottomNav: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#141A2C',
    paddingTop: 12,
    paddingBottom: 25,
    borderTopWidth: 1,
    borderTopColor: '#292F4A',
  },
  navItem: {
    alignItems: 'center',
    gap: 5,
  },
  navIcon: {
    color: '#858DA8',
    fontSize: 23,
  },
  navText: {
    color: '#858DA8',
    fontSize: 10,
  },
  selected: {
    color: '#A99AFF',
  },
});
