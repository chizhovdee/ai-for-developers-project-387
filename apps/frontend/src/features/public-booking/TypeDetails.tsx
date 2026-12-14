import { Button, Alert } from '@mantine/core';
import { apiFailure } from '../../api/client';
import { usePublicType } from './hooks';
import { BookingFlow } from './BookingFlow';

export function TypeDetails({ code }: { code: string }) {
  const query = usePublicType(code);
  const failure = apiFailure(query.error);
  const unavailable = failure?.code === 'MEETING_TYPE_UNAVAILABLE';
  const missing = failure?.status === 404 || failure?.status === 400;
  const item = query.data;
  return (
    <>
      {query.isFetching && <output>Загружаем тип встречи…</output>}
      {!query.isFetching &&
        query.isError &&
        (unavailable ? (
          <>
            <h1>Тип встречи недоступен</h1>
            <p>Тип встречи удалён, новая запись недоступна.</p>
          </>
        ) : missing ? (
          <h1>Тип встречи не найден</h1>
        ) : (
          <Alert role="alert" color="orange">
            <p>Не удалось загрузить тип встречи</p>
            <Button onClick={() => void query.refetch()}>Повторить</Button>
          </Alert>
        ))}
      {!query.isFetching && !query.isError && item && (
        <>
          <h1>{item.name}</h1>
          <p className="duration-metadata">Длительность · {item.durationMinutes} мин</p>
          <p className="type-description">{item.description}</p>
          <BookingFlow type={item} />
        </>
      )}
    </>
  );
}
