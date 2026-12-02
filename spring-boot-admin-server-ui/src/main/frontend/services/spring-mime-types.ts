export const actuatorMimeTypes = [
  'application/vnd.spring-boot.actuator.v3+json',
  'application/vnd.spring-boot.actuator.v2+json',
  'application/vnd.spring-boot.actuator.v1+json',
  'application/json',
];

export function isModernActuatorResponse(
  contentType: string | undefined,
  modernPayload: boolean,
) {
  const mimeType = contentType?.split(';', 1)[0].trim().toLowerCase();
  return (
    mimeType === 'application/vnd.spring-boot.actuator.v2+json' ||
    mimeType === 'application/vnd.spring-boot.actuator.v3+json' ||
    (mimeType === 'application/json' && modernPayload)
  );
}
