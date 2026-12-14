import { OperationFailure } from './failures.js';

export type MeetingType = {
  id: number;
  code: string;
  name: string;
  description: string;
  durationMinutes: number;
  deleted: boolean;
};

export function requireAvailableType(type: MeetingType | undefined, purpose: 'read' | 'book') {
  if (!type)
    throw new OperationFailure('not-found', 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
  if (type.deleted)
    throw new OperationFailure(
      purpose === 'book' ? 'conflict' : 'not-found',
      'MEETING_TYPE_UNAVAILABLE',
      purpose === 'book' ? 'Тип встречи недоступен для новой записи' : 'Тип встречи недоступен',
    );
  return type;
}

function invalid(field: string, message: string): never {
  throw new OperationFailure('invalid', 'VALIDATION_ERROR', 'Проверьте поля формы', [
    { field, message },
  ]);
}

export function validateCode(code: string) {
  if (code.length < 1 || code.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(code)) {
    invalid('code', 'Код: 1–64 строчных латинских буквы или цифры, одиночные дефисы только внутри');
  }
  return code;
}

export function validateMeetingType(body: unknown) {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  function text(field: string, max: number) {
    const raw = input[field];
    if (typeof raw !== 'string') invalid(field, 'Введите текст');
    const value = raw.trim();
    if (value.length < 1 || value.length > max) invalid(field, `От 1 до ${max} символов`);
    return value;
  }
  const code = validateCode(text('code', 64));
  const name = text('name', 100);
  const description = text('description', 2000);
  const durationMinutes = input['durationMinutes'];
  if (
    typeof durationMinutes !== 'number' ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480 ||
    durationMinutes % 5 !== 0
  ) {
    invalid('durationMinutes', 'Длительность: целое число от 5 до 480 минут с шагом 5');
  }
  return { code, name, description, durationMinutes };
}
