import { useState } from 'react';
import { id, phoneNumber, validPhone, type Contact } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Notice, Row, Screen } from '@/nova/ui';

export default function ContactsScreen() {
  const { data, update } = useNova();
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [remove, setRemove] = useState<string>();
  const [busy, setBusy] = useState(false);

  function edit(contact?: Contact) {
    setEditing(contact?.id);
    setName(contact?.name ?? '');
    setPhone(contact?.phone ?? '');
    setMessage('');
  }
  async function save() {
    if (!name.trim() || !validPhone(phone)) { setMessage('Enter a name and a valid phone number.'); return; }
    const number = phoneNumber(phone);
    if (data.contacts.some(contact => contact.id !== editing && contact.phone === number)) {
      setMessage('This phone number is already saved.'); return;
    }
    setBusy(true);
    const saved = await update(current => ({
      ...current,
      contacts: editing ? current.contacts.map(contact => contact.id === editing
        ? { ...contact, name: name.trim(), phone: number } : contact)
        : [...current.contacts, { id: id(), name: name.trim(), phone: number, primary: current.contacts.length === 0 }],
    }));
    setBusy(false);
    if (saved) { edit(); setMessage(editing ? 'Contact updated.' : 'Contact added.'); }
  }
  return <Screen title="Trusted contacts" subtitle="Choose people you trust. Contact details stay on this device.">
    <Card><Heading>{editing ? 'Edit contact' : 'Add contact'}</Heading>
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={30} />
      <Row><Button label="Save contact" disabled={busy} onPress={save} />
        {editing && <Button label="Cancel edit" tone="quiet" onPress={() => edit()} />}
      </Row>
    </Card>
    {!!message && <Notice>{message}</Notice>}
    {!data.contacts.length && <Copy>No trusted contacts yet.</Copy>}
    {data.contacts.map(contact => <Card key={contact.id}>
      <Heading>{contact.name}{contact.primary ? ' · Primary' : ''}</Heading><Copy>{contact.phone}</Copy>
      {remove === contact.id ? <Row>
        <Button label="Keep contact" tone="quiet" onPress={() => setRemove(undefined)} />
        <Button label="Confirm remove contact" tone="danger" onPress={async () => {
          if (await update(current => {
            const contacts = current.contacts.filter(item => item.id !== contact.id);
            if (!contacts.some(item => item.primary) && contacts[0]) contacts[0] = { ...contacts[0], primary: true };
            return { ...current, contacts, journeys: current.journeys.map(journey => ({
              ...journey, contactIds: journey.contactIds.filter(id => id !== contact.id),
            })) };
          })) { setRemove(undefined); if (editing === contact.id) edit(); }
        }} />
      </Row> : <Row>
        <Button label="Edit" tone="quiet" onPress={() => edit(contact)} />
        {!contact.primary && <Button label="Set primary" tone="quiet" onPress={() => update(current => ({
          ...current, contacts: current.contacts.map(item => ({ ...item, primary: item.id === contact.id })),
        }))} />}
        <Button label="Remove" tone="danger" onPress={() => setRemove(contact.id)} />
      </Row>}
    </Card>)}
  </Screen>;
}
