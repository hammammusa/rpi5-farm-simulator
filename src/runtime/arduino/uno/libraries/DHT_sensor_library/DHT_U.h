// DHT_U.h (Adafruit DHT sensor library 1.4.6): DHT sensors through the Adafruit Unified Sensor
// API. Needs the "Adafruit Unified Sensor" library.
#ifndef DHT_U_H
#define DHT_U_H

#include <Adafruit_Sensor.h>
#include <DHT.h>

#define DHT_SENSOR_VERSION 1

class DHT_Unified {
 public:
  DHT_Unified(uint8_t pin, uint8_t type, uint8_t count = 6, int32_t tempSensorId = -1, int32_t humiditySensorId = -1);
  void begin() { _dht.begin(); }

  class Temperature : public Adafruit_Sensor {
   public:
    Temperature(DHT_Unified *parent, int32_t id) : _parent(parent), _id(id) {}
    bool getEvent(sensors_event_t *event);
    void getSensor(sensor_t *sensor);

   private:
    DHT_Unified *_parent;
    int32_t _id;
  };

  class Humidity : public Adafruit_Sensor {
   public:
    Humidity(DHT_Unified *parent, int32_t id) : _parent(parent), _id(id) {}
    bool getEvent(sensors_event_t *event);
    void getSensor(sensor_t *sensor);

   private:
    DHT_Unified *_parent;
    int32_t _id;
  };

  Temperature temperature() { return _temp; }
  Humidity humidity() { return _humidity; }

 private:
  DHT _dht;
  uint8_t _type;
  Temperature _temp;
  Humidity _humidity;
  void setName(sensor_t *sensor);
  void setMinDelay(sensor_t *sensor) { sensor->min_delay = _type == DHT11 ? 1000000L : 2000000L; }
};

#endif
