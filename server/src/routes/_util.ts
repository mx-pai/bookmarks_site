import { z } from 'zod';

export function zodBadRequest(reply: any, err: z.ZodError | Error) {
  reply.code(400).send({
    error: 'Bad Request',
    message: err instanceof z.ZodError ? 'Validation failed' : err.message,
    details:
      err instanceof z.ZodError
        ? err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
        : undefined,
  });
}
