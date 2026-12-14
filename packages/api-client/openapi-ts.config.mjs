export default {
  input: '../api-contract/generated/openapi.json',
  output: 'src/generated',
  plugins: [
    '@hey-api/typescript',
    '@hey-api/sdk',
    '@hey-api/client-fetch',
    '@tanstack/react-query',
  ],
};
