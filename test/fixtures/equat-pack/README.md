`bundle.equat` was written by another writer, `equat pack` of https://github.com/hfu/equat at 08b47a1 (CC0), from the face bundle
that `bundle.ts` makes. It is the interoperability fixture of `test/equat-source.test.ts`. To make it again, from the repository root:

```sh
npx esbuild test/fixtures/equat-pack/bundle.ts --bundle --platform=node --format=esm --outfile=demo/build/equat-fixture.mjs
```

```sh
node demo/build/equat-fixture.mjs /tmp/equat-fixture
```

```sh
node <hfu/equat>/packages/writer/dist/cli.js pack /tmp/equat-fixture -o test/fixtures/equat-pack/bundle.equat
```
