import { useRef, useState } from 'react';
import { Alert, Button, Group, Modal } from '@mantine/core';
import type { MeetingType } from '@calendar/api-client';
import { apiFailure } from '../../api/client';
import { useDeleteType } from './mutations';

export function DeleteType({
  item,
  close,
  deleted,
}: {
  item: MeetingType;
  close: () => void;
  deleted: () => void;
}) {
  const mutation = useDeleteType(item);
  const [failure, setFailure] = useState<string>();
  const sending = useRef(false);
  async function remove() {
    if (sending.current) return;
    sending.current = true;
    setFailure(undefined);
    try {
      await mutation.mutateAsync({ path: { id: item.id } });
      deleted();
    } catch (error) {
      setFailure(
        apiFailure(error)?.message ??
          'Не удалось подтвердить удаление. Проверьте соединение и повторите запрос',
      );
    } finally {
      sending.current = false;
    }
  }
  const pending = mutation.isPending;
  return (
    <Modal
      opened
      onClose={() => {
        if (!sending.current) close();
      }}
      title="Удалить тип встречи?"
      closeButtonProps={{ 'aria-label': 'Закрыть', disabled: pending }}
    >
      <p className="type-description">{item.name}</p>
      <p>
        Новые записи станут недоступны. Существующие бронирования останутся в силе и продолжат
        занимать время. Публичный код останется занятым.
      </p>
      {failure && (
        <Alert role="alert" color="orange">
          {failure}
        </Alert>
      )}
      <Group justify="flex-end" mt="md">
        <Button variant="default" data-autofocus disabled={pending} onClick={close}>
          Не удалять
        </Button>
        <Button disabled={pending} onClick={() => void remove()}>
          {pending ? 'Удаляем…' : 'Удалить'}
        </Button>
      </Group>
    </Modal>
  );
}
