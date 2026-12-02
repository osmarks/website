// horrors

import { createRequire, registerHooks } from 'node:module';
import { resolve, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);

export default function execModule(source, filename) {
    const path = resolve(
        dirname(filename),
        `${basename(filename)}.${randomUUID()}.mjs`
    );
    const url = pathToFileURL(path).href;

    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (specifier === path)
                return { url, format: 'module', shortCircuit: true };

            return next(specifier, context);
        },
        load(id, context, next) {
            if (id === url)
                return { source, format: 'module', shortCircuit: true };

            return next(id, context);
        }
    });

    try {
        return require(path);
    } finally {
        hooks.deregister();
    }
}
