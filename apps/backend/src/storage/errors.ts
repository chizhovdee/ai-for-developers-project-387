// Driver details stay with persistence. Unknown errors must remain technical
// failures, never evidence that a slot is occupied.
export function isMeetingTypeCodeTaken(error: unknown) {
  const details = error as { errcode?: number; message?: string };
  return details.errcode === 2067 && details.message?.includes('meeting_types.code');
}

export function storageFailure(error: unknown) {
  const details = error as { errcode?: number };
  if (details.errcode !== undefined && [5, 6].includes(details.errcode & 255)) {
    return { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' };
  }
  if (details.errcode !== undefined && [8, 10, 13, 14].includes(details.errcode & 255)) {
    return { code: 'STORAGE_UNAVAILABLE', message: 'Хранилище временно недоступно' };
  }
  return undefined;
}
