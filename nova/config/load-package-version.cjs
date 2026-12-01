// Direct Node startup must preserve npm's application-version fallback for telemetry.
process.env.npm_package_version = require('../package.json').version;
