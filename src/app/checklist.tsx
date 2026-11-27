import { useState } from 'react';
import { id } from '@/nova/model';
import { useNova } from '@/nova/store';
import { Button, Card, Copy, Field, Heading, Row, Screen } from '@/nova/ui';

export default function ChecklistScreen() {
  const { data, update } = useNova();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string>();
  const [busy, setBusy] = useState(false);
  return <Screen title="Travel checklist">
    <Copy>{data.checklist.filter(item => item.done).length} of {data.checklist.length} complete</Copy>
    <Card><Heading>{editing ? 'Edit checklist item' : 'Add checklist item'}</Heading>
      <Field label="Item" value={text} onChangeText={setText} maxLength={120} />
      <Row><Button label={editing ? 'Save item' : 'Add item'} disabled={!text.trim() || busy} onPress={async () => {
        setBusy(true);
        if (await update(current => ({
          ...current, checklist: editing ? current.checklist.map(item => item.id === editing ? { ...item, text: text.trim() } : item)
            : [...current.checklist, { id: id(), text: text.trim(), done: false }],
        }))) { setText(''); setEditing(undefined); }
        setBusy(false);
      }} />{editing && <Button label="Cancel edit" tone="quiet" onPress={() => { setEditing(undefined); setText(''); }} />}</Row>
    </Card>
    {data.checklist.map(item => <Card key={item.id}><Heading>{item.text}</Heading><Row>
      <Button label={item.done ? 'Completed · undo' : 'Mark complete'} selected={item.done} tone={item.done ? 'primary' : 'quiet'}
        onPress={() => update(current => ({
          ...current, checklist: current.checklist.map(saved => saved.id === item.id ? { ...saved, done: !saved.done } : saved),
        }))} />
      <Button label="Edit item" tone="quiet" onPress={() => { setEditing(item.id); setText(item.text); }} />
    </Row></Card>)}
  </Screen>;
}
