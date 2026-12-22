const {
  withAppBuildGradle,
  withGradleProperties,
} = require('@expo/config-plugins');

function setGradleProperty(properties, key, value) {
  const property = properties.find(
    (item) => item.type === 'property' && item.key === key
  );

  if (property) {
    property.value = value;
  } else {
    properties.push({ type: 'property', key, value });
  }
}

module.exports = function withAndroidBuildStability(config) {
  config = withGradleProperties(config, (config) => {
    const properties = config.modResults;

    setGradleProperty(
      properties,
      'org.gradle.jvmargs',
      '-Xmx4096m -XX:MaxMetaspaceSize=2048m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8'
    );
    setGradleProperty(
      properties,
      'kotlin.daemon.jvmargs',
      '-Xmx2048m -XX:MaxMetaspaceSize=1024m'
    );
    setGradleProperty(properties, 'org.gradle.parallel', 'false');
    setGradleProperty(properties, 'org.gradle.workers.max', '2');

    return config;
  });

  return withAppBuildGradle(config, (config) => {
    config.modResults.contents = config.modResults.contents.replace(
      /\n\s*lint\s*\{\s*\n\s*checkReleaseBuilds false\s*\n\s*abortOnError false\s*\n\s*\}\n/,
      '\n'
    );

    return config;
  });
};
