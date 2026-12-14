import { Button, Alert } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import { MeetingTypeCard } from '../components/MeetingTypeCard';
import { useMeetingTypes } from '../hooks/useMeetingTypes';

export function MeetingTypesPage() {
  const query = useMeetingTypes();
  return (
    <main className="types-page">
      <p className="eyebrow">Для гостей</p>
      <h1>Типы встреч</h1>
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
          <MeetingTypeCard key={item.id} item={item} />
        ))}
      </div>
      <Link className="text-link" to="/">
        На главную
      </Link>
    </main>
  );
}
