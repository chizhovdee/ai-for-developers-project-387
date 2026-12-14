import { useRef, useState } from 'react';
import { Alert, Button, Modal } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import type { MeetingType } from '@calendar/api-client';
import { OwnerNavigation } from '../components/OwnerNavigation';
import { MeetingTypeCard } from '../components/MeetingTypeCard';
import { useMeetingTypes } from '../hooks/useMeetingTypes';
import { CreateType } from '../features/owner-types/CreateType';
import { DeleteType } from '../features/owner-types/DeleteType';

export function OwnerTypesPage() {
  const query = useMeetingTypes();
  const [opened, setOpened] = useState(false);
  const [deleting, setDeleting] = useState<MeetingType>();
  const deleteTrigger = useRef<HTMLElement | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  return (
    <main className="types-page">
      <OwnerNavigation />
      <p className="eyebrow">Владелец календаря</p>
      <h1>Типы встреч</h1>
      <p className="notice">
        Учебный проект без защиты доступа. Используйте только вымышленные данные.
      </p>
      <Button ref={createButton} my="lg" onClick={() => setOpened(true)}>
        Создать тип встречи
      </Button>
      {query.isFetching && <output>Загружаем типы встреч…</output>}
      {query.isError && !query.isFetching && (
        <Alert role="alert" color="orange">
          <p>Не удалось загрузить типы встреч</p>
          <Button onClick={() => void query.refetch()}>Повторить</Button>
        </Alert>
      )}
      {query.data?.items.length === 0 && <p>Типов встреч пока нет</p>}
      <div className="type-list">
        {query.data?.items.map((item) => (
          <MeetingTypeCard
            key={item.id}
            item={item}
            onDelete={() => {
              deleteTrigger.current = document.activeElement as HTMLElement;
              setDeleting(item);
            }}
          />
        ))}
      </div>
      <Link className="text-link" to="/">
        На главную
      </Link>
      {deleting && (
        <DeleteType
          item={deleting}
          close={() => {
            setDeleting(undefined);
            deleteTrigger.current?.focus();
          }}
          deleted={() => {
            setDeleting(undefined);
            createButton.current?.focus();
          }}
        />
      )}
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Новый тип встречи"
        closeButtonProps={{ 'aria-label': 'Закрыть' }}
      >
        {opened && <CreateType close={() => setOpened(false)} />}
      </Modal>
    </main>
  );
}
