import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('indiclab-simulation-alpha12'))return n(s.replace('/dist/','/src/').replace(/\.js$/,'.ts'),c);return n(s,c)}});
