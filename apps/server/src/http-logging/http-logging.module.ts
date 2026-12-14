import { Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";

import { HttpExceptionFilter } from "~/http-logging/http-exception.filter";
import { HttpLoggerMiddleware } from "~/http-logging/http-logger.middleware";
import { UntrustedProxyMiddleware } from "~/http-logging/untrusted-proxy.middleware";

@Module({
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    HttpLoggerMiddleware,
    UntrustedProxyMiddleware,
  ],
  exports: [HttpLoggerMiddleware, UntrustedProxyMiddleware],
})
export class HttpLoggingModule {}
