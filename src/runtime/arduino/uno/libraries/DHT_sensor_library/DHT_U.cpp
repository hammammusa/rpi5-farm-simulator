#include "DHT_U.h"

DHT_Unified::DHT_Unified(uint8_t pin, uint8_t type, uint8_t count, int32_t tempSensorId, int32_t humiditySensorId)
    : _dht(pin, type, count), _type(type), _temp(this, tempSensorId), _humidity(this, humiditySensorId) {}

void DHT_Unified::setName(sensor_t *sensor) {
  const char *n = _type == DHT11 ? "DHT11" : _type == DHT12 ? "DHT12" : _type == DHT21 ? "DHT21" : "DHT22";
  strncpy(sensor->name, n, sizeof(sensor->name) - 1);
  sensor->name[sizeof(sensor->name) - 1] = 0;
}

bool DHT_Unified::Temperature::getEvent(sensors_event_t *event) {
  memset(event, 0, sizeof(sensors_event_t));
  event->version = sizeof(sensors_event_t);
  event->sensor_id = _id;
  event->type = SENSOR_TYPE_AMBIENT_TEMPERATURE;
  event->timestamp = millis();
  event->temperature = _parent->_dht.readTemperature();
  return true;
}
void DHT_Unified::Temperature::getSensor(sensor_t *sensor) {
  memset(sensor, 0, sizeof(sensor_t));
  _parent->setName(sensor);
  sensor->version = DHT_SENSOR_VERSION;
  sensor->sensor_id = _id;
  sensor->type = SENSOR_TYPE_AMBIENT_TEMPERATURE;
  bool d11 = _parent->_type == DHT11;
  sensor->max_value = d11 ? 50.0F : 125.0F;
  sensor->min_value = d11 ? 0.0F : -40.0F;
  sensor->resolution = d11 ? 2.0F : 0.1F;
  _parent->setMinDelay(sensor);
}
bool DHT_Unified::Humidity::getEvent(sensors_event_t *event) {
  memset(event, 0, sizeof(sensors_event_t));
  event->version = sizeof(sensors_event_t);
  event->sensor_id = _id;
  event->type = SENSOR_TYPE_RELATIVE_HUMIDITY;
  event->timestamp = millis();
  event->relative_humidity = _parent->_dht.readHumidity();
  return true;
}
void DHT_Unified::Humidity::getSensor(sensor_t *sensor) {
  memset(sensor, 0, sizeof(sensor_t));
  _parent->setName(sensor);
  sensor->version = DHT_SENSOR_VERSION;
  sensor->sensor_id = _id;
  sensor->type = SENSOR_TYPE_RELATIVE_HUMIDITY;
  bool d11 = _parent->_type == DHT11;
  sensor->max_value = d11 ? 80.0F : 100.0F;
  sensor->min_value = d11 ? 20.0F : 0.0F;
  sensor->resolution = d11 ? 5.0F : 0.1F;
  _parent->setMinDelay(sensor);
}
