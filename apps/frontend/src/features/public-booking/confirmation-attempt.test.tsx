// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderRoute } from '../../test/render';
import type { BookingResult } from '@calendar/api-client';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

for (const bodyFailure of ['truncated JSON', 'unreadable body'] as const) {
  test(`a committed 201 with ${bodyFailure} keeps the frozen attempt until authoritative replay`, async () => {
    const bodies: unknown[] = [];
    const statuses: number[] = [];
    const committed: BookingResult = {
      serverNow: '2026-12-28T05:00:00.000Z',
      booking: {
        id: 8,
        meetingTypeId: 1,
        meetingTypeCode: 'intro',
        meetingTypeName: 'Знакомство',
        durationMinutes: 30,
        meetingTypeDeleted: false,
        startsAt: '2026-12-28T06:00:00.000Z',
        endsAt: '2026-12-28T06:30:00.000Z',
        guestName: 'Исходный гость',
        guestEmail: 'Guest@example.test',
        note: 'Исходная заметка',
        status: 'confirmed',
      },
    };
    vi.stubGlobal('scrollTo', vi.fn());
    vi.stubGlobal(
      'fetch',
      vi.fn<(request: Request) => Promise<Response>>(async (request) => {
        if (request.method === 'POST') {
          bodies.push(await request.json());
          const status = bodies.length === 1 ? 201 : 200;
          statuses.push(status);
          if (status === 200) return Response.json(committed, { status });
          // The server committed; delivery or consumption of its body failed.
          const response = new Response(JSON.stringify(committed).slice(0, -1), {
            status,
            headers: { 'Content-Type': 'application/json' },
          });
          if (bodyFailure === 'unreadable body')
            response.text = async () => {
              throw new TypeError('private body read diagnostic');
            };
          return response;
        }
        if (request.url.endsWith('/bookings/8')) return Response.json(committed);
        if (request.url.endsWith('/availability'))
          return Response.json({
            serverNow: committed.serverNow,
            ownerTimeZone: 'Europe/Moscow',
            windowStartDate: '2026-12-28',
            windowEndDate: '2027-01-10',
            slots: [{ startsAt: committed.booking.startsAt, endsAt: committed.booking.endsAt }],
          });
        return Response.json({
          id: 1,
          code: 'intro',
          name: 'Знакомство',
          description: '',
          durationMinutes: 30,
        });
      }),
    );
    renderRoute('/book/intro');
    fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
    fireEvent.change(screen.getByLabelText('Имя'), { target: { value: ' Исходный гость ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Guest@example.test' } });
    fireEvent.change(screen.getByLabelText('Заметка'), { target: { value: 'Исходная заметка' } });
    const form = screen.getByRole('button', { name: 'Подтвердить запись' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByText(/Не удалось подтвердить результат/);
    expect(bodies).toHaveLength(1);
    for (const label of ['Имя', 'Email', 'Заметка'])
      expect(screen.getByLabelText(label).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Назад к календарю' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.queryByRole('heading', { name: 'Запись подтверждена' })).toBeNull();
    expect(screen.queryByText(/private body read diagnostic|Expected .*JSON/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить прежнюю попытку' }));
    await screen.findByRole('heading', { name: 'Запись подтверждена' });
    expect(statuses).toEqual([201, 200]);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[0]).toEqual({
      guestName: ' Исходный гость ',
      guestEmail: 'Guest@example.test',
      note: 'Исходная заметка',
      meetingTypeId: 1,
      startsAt: committed.booking.startsAt,
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });
}

for (const outcome of ['503', 'abort'] as const) {
  test(`${outcome} is not rollback: retry freezes payload and UUID, not just mutation status`, async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('scrollTo', vi.fn());
    vi.stubGlobal(
      'fetch',
      vi.fn<(request: Request) => Promise<Response>>(async (request) => {
        if (request.method === 'POST') {
          bodies.push(await request.json());
          if (outcome === 'abort') throw new DOMException('private diagnostic', 'AbortError');
          // A domain-looking body alone is not evidence of a definite refusal.
          return Response.json(
            { code: 'SLOT_CONFLICT', message: 'private diagnostic' },
            { status: 503 },
          );
        }
        if (request.url.endsWith('/availability'))
          return Response.json({
            serverNow: '2026-12-28T05:00:00.000Z',
            ownerTimeZone: 'Europe/Moscow',
            windowStartDate: '2026-12-28',
            windowEndDate: '2027-01-10',
            slots: [{ startsAt: '2026-12-28T06:00:00.000Z', endsAt: '2026-12-28T06:30:00.000Z' }],
          });
        return Response.json({
          id: 1,
          code: 'intro',
          name: 'Знакомство',
          description: '',
          durationMinutes: 30,
        });
      }),
    );
    renderRoute('/book/intro');
    fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
    fireEvent.change(screen.getByLabelText('Имя'), { target: { value: ' Исходный гость ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Guest@example.test' } });
    const form = screen.getByRole('button', { name: 'Подтвердить запись' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByText(/Не удалось подтвердить результат/);
    expect(bodies).toHaveLength(1);
    expect(screen.getByLabelText('Имя').hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Назад к календарю' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.queryByText(/private diagnostic/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Запись подтверждена' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить прежнюю попытку' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[0]).toMatchObject({
      guestName: ' Исходный гость ',
      guestEmail: 'Guest@example.test',
      meetingTypeId: 1,
      startsAt: '2026-12-28T06:00:00.000Z',
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await screen.findByRole('button', { name: 'Повторить прежнюю попытку' });
  });
}
