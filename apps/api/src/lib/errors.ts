export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public expose = true) { super(message); }
}
export const notFound = (what = "Recurso") => new AppError(404, "not_found", `${what} não encontrado.`);
export const forbidden = () => new AppError(403, "forbidden", "Acesso negado.");
export const conflict = (code: string, msg: string) => new AppError(409, code, msg);
export const bad = (code: string, msg: string) => new AppError(400, code, msg);
export const isDup = (e: any, key?: string) => e?.errno === 1062 && (!key || String(e.sqlMessage ?? "").includes(key));
