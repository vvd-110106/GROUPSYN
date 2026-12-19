export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message: string;
  timestamp: string;
  traceId?: string;
}

export interface PageResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface FieldErrorItem {
  field: string;
  message: string;
}

export interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    fieldErrors?: FieldErrorItem[];
  };
  timestamp: string;
  traceId?: string;
}

export interface NormalizedApiError {
  status: number;
  code: string;
  message: string;
  fieldErrors?: FieldErrorItem[];
  traceId?: string;
  retryAfterSeconds?: number;
}
