import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Group, TextInput, Textarea } from '@mantine/core';
import type { ApiError } from '@calendar/api-client';
import { apiFailure } from '../../api/client';
import { useCreateType } from './mutations';
import './owner-types.css';

export function CreateType({ close }: { close: () => void }) {
  const [values, setValues] = useState({
    code: '',
    name: '',
    description: '',
    durationMinutes: '',
  });
  const [failure, setFailure] = useState<ApiError>();
  const mutation = useCreateType();
  const sending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setFailure(undefined);
    try {
      await mutation.mutateAsync({
        body: {
          ...values,
          durationMinutes: values.durationMinutes === '' ? NaN : Number(values.durationMinutes),
        },
      });
      if (active.current) close();
    } catch (error) {
      if (active.current)
        setFailure(
          apiFailure(error) ?? {
            code: 'NETWORK_ERROR',
            message: 'Не удалось создать тип. Проверьте соединение и список перед повтором',
          },
        );
    } finally {
      sending.current = false;
    }
  }
  const labels = {
    name: 'Название',
    code: 'Публичный код',
    description: 'Описание',
    durationMinutes: 'Длительность, минуты',
  };
  return (
    <form className="owner-type-form" onSubmit={(event) => void submit(event)} noValidate>
      {failure && (
        <Alert role="alert" color="orange">
          {failure.message}
        </Alert>
      )}
      {(Object.keys(labels) as (keyof typeof labels)[]).map((field) => {
        const error = failure?.fieldErrors?.find((item) => item.field === field)?.message;
        const props = {
          id: field,
          name: field,
          label: labels[field],
          error,
          value: values[field],
          disabled: mutation.isPending,
          'aria-invalid': Boolean(error),
          onChange: (event: { target: { value: string } }) =>
            setValues({ ...values, [field]: event.target.value }),
        };
        return (
          <Fragment key={field}>
            {field === 'description' ? (
              <Textarea {...props} rows={4} />
            ) : (
              <TextInput
                {...props}
                data-autofocus={field === 'name' || undefined}
                type={field === 'durationMinutes' ? 'number' : 'text'}
                {...(field === 'durationMinutes' ? { min: 5, max: 480, step: 5 } : {})}
              />
            )}
            {field === 'code' && (
              <p className="owner-type-hint">
                Код: 1–64 строчных латинских буквы или цифры, одиночные дефисы внутри.
              </p>
            )}
          </Fragment>
        );
      })}
      <p className="owner-type-hint">
        Название до 100, описание до 2000 символов. Длительность 5–480 минут, шаг 5.
      </p>
      <Group justify="flex-end">
        <Button variant="default" type="button" onClick={close}>
          Отмена
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Создаём…' : 'Создать'}
        </Button>
      </Group>
    </form>
  );
}
