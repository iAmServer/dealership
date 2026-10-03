import { RequestMethod } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AUDIT_ACTION } from '../src/audit/audited.decorator.js';
import { REQUIRED_PERMISSIONS } from '../src/auth/permissions.decorator.js';
import { IS_PUBLIC } from '../src/auth/public.decorator.js';

type Class = abstract new (...args: never[]) => object;

/** Nest's own metadata keys for module contents and route handlers. */
const MODULE_IMPORTS = 'imports';
const MODULE_CONTROLLERS = 'controllers';
const ROUTE_METHOD = 'method';

function controllersOf(module: Class, seen = new Set<Class>()): Class[] {
  if (seen.has(module)) return [];
  seen.add(module);
  const imports: Class[] = Reflect.getMetadata(MODULE_IMPORTS, module) ?? [];
  const controllers: Class[] = Reflect.getMetadata(MODULE_CONTROLLERS, module) ?? [];
  return [
    ...controllers,
    // Dynamic modules ({ module, ... }) are third-party and expose no routes here.
    ...imports
      .filter((entry) => typeof entry === 'function')
      .flatMap((entry) => controllersOf(entry, seen)),
  ];
}

function routeHandlers(controller: Class): [string, object][] {
  const prototype = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototype)
    .filter((name) => name !== 'constructor')
    .map((name): [string, unknown] => [name, prototype[name]])
    .filter((entry): entry is [string, object] => typeof entry[1] === 'function')
    .filter(([, handler]) => Reflect.getMetadata(ROUTE_METHOD, handler) !== undefined);
}

describe('route access declarations', () => {
  it('every route is either @Public() or declares its permissions', () => {
    const undeclared: string[] = [];
    let routes = 0;

    for (const controller of controllersOf(AppModule)) {
      for (const [name, handler] of routeHandlers(controller)) {
        routes++;
        const isPublic =
          Reflect.getMetadata(IS_PUBLIC, handler) ?? Reflect.getMetadata(IS_PUBLIC, controller);
        const permissions =
          Reflect.getMetadata(REQUIRED_PERMISSIONS, handler) ??
          Reflect.getMetadata(REQUIRED_PERMISSIONS, controller);
        if (!isPublic && permissions === undefined) undeclared.push(`${controller.name}.${name}`);
      }
    }

    expect(routes).toBeGreaterThan(5);
    expect(undeclared).toEqual([]);
  });

  it('every mutating route is @Audited or explicitly @NotAudited', () => {
    const undeclared: string[] = [];
    for (const controller of controllersOf(AppModule)) {
      for (const [name, handler] of routeHandlers(controller)) {
        if (Reflect.getMetadata(ROUTE_METHOD, handler) === RequestMethod.GET) continue;
        if (Reflect.getMetadata(AUDIT_ACTION, handler) === undefined)
          undeclared.push(`${controller.name}.${name}`);
      }
    }
    expect(undeclared).toEqual([]);
  });
});
