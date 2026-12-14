import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Alert, Button, Group, TextInput, Textarea } from '@mantine/core';
import type { MeetingType, Slot } from '@calendar/api-client';
import { AvailabilityCalendar } from './AvailabilityCalendar';
import { deviceTimeZone, guestZone, intervalLabel } from '../../helpers/time';
import { useConfirmationAttempt } from './confirmation-attempt';
import './public-booking.css';

export function BookingFlow({ type }: { type: MeetingType }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<{ slot: Slot; timeZone: string }>();
  const [values, setValues] = useState({ guestName: '', guestEmail: '', note: '' });
  const attempt = useConfirmationAttempt();
  const { pending, unknown, failure } = attempt;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (selected) heading.current?.focus();
  }, [selected]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    const outcome = await attempt.confirm({
      ...values,
      meetingTypeId: type.id,
      startsAt: selected.slot.startsAt,
    });
    if (outcome && 'booking' in outcome)
      await navigate({ to: '/bookings/$id', params: { id: String(outcome.booking.booking.id) } });
    else if (outcome?.calendar) setSelected(undefined);
  }
  return (
    <>
      {failure && (
        <Alert role="alert" color="orange">
          {failure.message}
        </Alert>
      )}
      {!selected ? (
        <AvailabilityCalendar
          meetingTypeId={type.id}
          onSelect={(slot, timeZone) => setSelected({ slot, timeZone })}
        />
      ) : (
        <section aria-label="Подтверждение записи">
          <h2 tabIndex={-1} ref={heading}>
            Подтверждение записи
          </h2>
          <p>{type.name}</p>
          <p className="duration-metadata">Длительность · {type.durationMinutes} мин</p>
          <p className="meeting-time">
            <span>Время встречи</span>
            <time dateTime={selected.slot.startsAt}>
              {intervalLabel(selected.slot, selected.timeZone)}
            </time>
          </p>
          <p>Часовой пояс: {selected.timeZone}</p>
          {guestZone(deviceTimeZone()).fallback && (
            <Alert role="alert" color="orange">
              Не удалось определить часовой пояс устройства. Используется Москва.
            </Alert>
          )}
          <p className="notice">Время не удерживается до подтверждения записи.</p>
          <form className="booking-form" noValidate onSubmit={(event) => void submit(event)}>
            {(['guestName', 'guestEmail', 'note'] as const).map((field) => {
              const error = failure?.fieldErrors?.find((item) => item.field === field)?.message;
              const props = {
                id: field,
                name: field,
                value: values[field],
                error,
                label: { guestName: 'Имя', guestEmail: 'Email', note: 'Заметка' }[field],
                disabled: pending || unknown,
                'aria-invalid': Boolean(error),
                onChange: (event: { target: { value: string } }) =>
                  setValues({ ...values, [field]: event.target.value }),
              };
              return field === 'note' ? (
                <Textarea key={field} {...props} rows={4} />
              ) : (
                <TextInput
                  key={field}
                  {...props}
                  type={field === 'guestEmail' ? 'email' : 'text'}
                  autoComplete={field === 'guestEmail' ? 'email' : 'name'}
                />
              );
            })}
            <Group justify="flex-end">
              <Button
                variant="default"
                type="button"
                disabled={pending || unknown}
                onClick={() => setSelected(undefined)}
              >
                Назад к календарю
              </Button>
              <Button type="submit" disabled={pending}>
                {pending
                  ? 'Подтверждаем…'
                  : unknown
                    ? 'Повторить прежнюю попытку'
                    : 'Подтвердить запись'}
              </Button>
            </Group>
          </form>
        </section>
      )}
    </>
  );
}
