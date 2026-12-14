import { useState } from 'react';
import { Alert, Button } from '@mantine/core';
import type { Availability, Slot } from '@calendar/api-client';
import {
  deviceTimeZone,
  guestZone,
  intervalLabel,
  localDate,
  slotTimeLabel,
} from '../../helpers/time';
import { apiFailure } from '../../api/client';
import { useAvailability } from './hooks';
import './calendar.css';

function Calendar({
  availability,
  timeZone: deviceZone,
  onSelect,
}: {
  availability: Availability;
  timeZone: string | undefined;
  onSelect?: (slot: Slot, timeZone: string) => void;
}) {
  const { timeZone, fallback } = guestZone(deviceZone);
  const byDay = new Map<string, Slot[]>();
  for (const slot of availability.slots) {
    const date = localDate(slot.startsAt, timeZone);
    byDay.set(date, [...(byDay.get(date) ?? []), slot]);
  }
  // Convert the owner's existing window, never calculate a second guest window.
  const rangeStart = localDate(`${availability.windowStartDate}T00:00:00.000+03:00`, timeZone);
  const rangeEnd = localDate(`${availability.windowEndDate}T23:59:59.999+03:00`, timeZone);
  const firstDay = byDay.keys().next().value ?? rangeStart;
  const [selectedDate, setSelectedDate] = useState(firstDay);
  const [month, setMonth] = useState(firstDay.slice(0, 7));
  const [selectedSlot, setSelectedSlot] = useState<Slot>();
  const monthStart = new Date(`${month}-01T00:00:00.000Z`);
  const weekdayOffset = (monthStart.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0),
  ).getUTCDate();
  function changeMonth(offset: number) {
    const nextMonth = new Date(
      Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + offset, 1),
    )
      .toISOString()
      .slice(0, 7);
    setMonth(nextMonth);
    setSelectedDate([...byDay.keys()].find((date) => date.startsWith(nextMonth)) ?? '');
    setSelectedSlot(undefined);
  }
  const cells = Array.from(
    { length: Math.ceil((weekdayOffset + daysInMonth) / 7) * 7 },
    (_, index) => {
      const day = index - weekdayOffset + 1;
      return day >= 1 && day <= daysInMonth
        ? `${month}-${String(day).padStart(2, '0')}`
        : undefined;
    },
  );
  return (
    <section className="availability" aria-label="Свободное время">
      <h2>Свободное время</h2>
      <p>Часовой пояс: {timeZone}</p>
      {fallback && (
        <Alert role="alert" color="orange">
          Не удалось определить часовой пояс устройства. Используется Москва.
        </Alert>
      )}
      <p>
        Диапазон местных дат: {rangeStart} — {rangeEnd}
      </p>
      {availability.slots.length === 0 ? (
        <p>Свободных слотов в этом окне нет</p>
      ) : (
        <div className="availability-grid">
          <div className="calendar-panel">
            <div className="calendar-navigation">
              <Button
                variant="default"
                aria-label="Предыдущий месяц"
                disabled={month <= rangeStart.slice(0, 7)}
                onClick={() => changeMonth(-1)}
              >
                ←
              </Button>
              <h3 aria-live="polite">
                {new Intl.DateTimeFormat('ru', {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(monthStart)}
              </h3>
              <Button
                variant="default"
                aria-label="Следующий месяц"
                disabled={month >= rangeEnd.slice(0, 7)}
                onClick={() => changeMonth(1)}
              >
                →
              </Button>
            </div>
            <table className="calendar-month" aria-label="Календарь свободных дат">
              <thead>
                <tr>
                  {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => (
                    <th scope="col" key={day}>
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: cells.length / 7 }, (_, week) => (
                  <tr key={week}>
                    {cells.slice(week * 7, week * 7 + 7).map((date, index) => (
                      <td key={date ?? index}>
                        {date && (
                          <Button
                            variant={selectedDate === date ? 'filled' : 'default'}
                            aria-label={date}
                            aria-pressed={selectedDate === date}
                            disabled={!byDay.has(date)}
                            onClick={() => {
                              setSelectedDate(date);
                              setSelectedSlot(undefined);
                            }}
                          >
                            {Number(date.slice(-2))}
                          </Button>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section className="slots-panel" aria-label="Слоты выбранного дня">
            <h3>
              {selectedDate ? `Слоты на ${selectedDate}` : 'В этом месяце свободных слотов нет'}
            </h3>
            <div className="slot-list">
              {(byDay.get(selectedDate) ?? []).map((slot) => (
                <Button
                  variant={selectedSlot?.startsAt === slot.startsAt ? 'filled' : 'default'}
                  className="slot-button"
                  key={slot.startsAt}
                  aria-label={`${intervalLabel(slot, timeZone)} · ${timeZone}`}
                  aria-pressed={selectedSlot?.startsAt === slot.startsAt}
                  onClick={() => {
                    setSelectedSlot(slot);
                    onSelect?.(slot, timeZone);
                  }}
                >
                  {slotTimeLabel(slot, timeZone)}
                </Button>
              ))}
            </div>
            {selectedSlot && <output>Выбрано: {intervalLabel(selectedSlot, timeZone)}</output>}
          </section>
        </div>
      )}
      <p className="notice">Время не удерживается до подтверждения записи.</p>
    </section>
  );
}

export function AvailabilityCalendar({
  meetingTypeId,
  timeZone = deviceTimeZone(),
  onSelect,
}: {
  meetingTypeId: number;
  timeZone?: string;
  onSelect?: (slot: Slot, timeZone: string) => void;
}) {
  const query = useAvailability(meetingTypeId);
  const availability = query.data;
  const missing = apiFailure(query.error)?.status === 404;
  return (
    <>
      {query.isFetching && <output>Загружаем свободное время…</output>}
      {!query.isFetching && query.isError && missing && (
        <Alert role="alert" color="orange">
          Тип встречи недоступен
        </Alert>
      )}
      {!query.isFetching && query.isError && !missing && (
        <Alert role="alert" color="orange">
          <p>Не удалось загрузить свободное время</p>
          <Button onClick={() => void query.refetch()}>Повторить</Button>
        </Alert>
      )}
      {!query.isFetching && !query.isError && availability && (
        <Calendar
          key={`${meetingTypeId}-${query.dataUpdatedAt}-${timeZone}`}
          availability={availability}
          timeZone={timeZone}
          onSelect={onSelect}
        />
      )}
    </>
  );
}
