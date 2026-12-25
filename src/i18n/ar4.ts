// Arabic UI strings for the microcontroller boards (ESP32 …).
export const AR4: Record<string, string> = {
  Controller: 'المتحكم',
  Reset: 'إعادة ضبط',
  'Run this controller only': 'تشغيل هذا المتحكم فقط',
  'EN button: restart the program from the beginning': 'زر EN: إعادة تشغيل البرنامج من البداية',
  'Open main file': 'فتح الملف الرئيسي',
  'Board reset — restarting the program…': 'إعادة ضبط اللوحة — يُعاد تشغيل البرنامج…',
  'Main file not found: {f}': 'الملف الرئيسي غير موجود: {f}',
  MQTT: 'MQTT',
  Broker: 'الوسيط',
  clients: 'العملاء',
  'read error': 'خطأ قراءة',
  'write error': 'خطأ كتابة',
  Topic: 'الموضوع',
  Payload: 'الحمولة',
  Publish: 'نشر',
  'Add a Wiren Board 7.4 to the project: its MQTT broker carries the devices of every controller (ESP32 boards publish to it over Wi-Fi).':
    'أضف Wiren Board 7.4 إلى المشروع: يحمل وسيط MQTT الخاص به أجهزة كل المتحكمات (تنشر لوحات ESP32 إليه عبر Wi-Fi).',
  'The Wiren Board is not powered: connect 9…48 V DC to V+ and GND. Its MQTT broker runs only while it is on.':
    'لوحة Wiren Board غير مغذّاة: وصّل جهداً مستمراً من 9 إلى 48 فولت إلى V+ وGND. يعمل وسيط MQTT فقط أثناء تشغيلها.',
  'ESP32: MicroPython programs run in the official MicroPython 1.29 WebAssembly port; Arduino sketches are compiled by Clang/LLVM 22 to WebAssembly with the simulator’s Arduino-ESP32 core subset. The Xtensa CPU, ESP-IDF, FreeRTOS and the radio are not emulated; Wi-Fi is a virtual LAN.':
    'ESP32: تعمل برامج MicroPython في منفذ WebAssembly الرسمي لـ MicroPython 1.29؛ وتُترجم شيفرات Arduino بمترجم Clang/LLVM 22 إلى WebAssembly مع جزء من نواة Arduino-ESP32 الخاصة بالمحاكي. لا تُحاكى وحدة المعالجة Xtensa ولا ESP-IDF ولا FreeRTOS ولا الراديو؛ شبكة Wi-Fi افتراضية.',
  'Wiren Board 7.4: wb-rules scripts run in a QuickJS sandbox against simulated wb-mqtt-gpio/adc/w1/serial drivers and an MQTT broker. Debian/Linux, the web interface and CAN are not emulated.':
    'Wiren Board 7.4: تعمل نصوص wb-rules في بيئة QuickJS معزولة مع مشغلات wb-mqtt-gpio/adc/w1/serial محاكاة ووسيط MQTT. لا يُحاكى نظام Debian/Linux ولا واجهة الويب ولا CAN.',
  'Arduino Uno: sketches are built like the Arduino IDE does (merged tabs, prototypes, library discovery, avr-gcc style messages) but compiled by Clang/LLVM 22 to WebAssembly and run on the simulator’s Arduino AVR core API. The ATmega328P is not emulated instruction by instruction: no register access (PORTB, TCCR1A …), int is 32-bit instead of 16-bit, and the size report is an estimate.':
    'Arduino Uno: تُبنى الشيفرات كما يفعل Arduino IDE (دمج التبويبات، النماذج الأولية للدوال، اكتشاف المكتبات، رسائل بأسلوب avr-gcc) لكنها تُترجم بمترجم Clang/LLVM 22 إلى WebAssembly وتعمل على واجهة نواة Arduino AVR الخاصة بالمحاكي. لا يُحاكى المعالج ATmega328P تعليمةً بتعليمة: لا وصول إلى السجلات (PORTB وTCCR1A …)، والنوع int بطول 32 بت بدلاً من 16 بت، وتقرير الحجم تقديري.',
  'Search': 'بحث',
  'Basic': 'أساسيات',
  'Start Simulation': 'بدء المحاكاة',
  'Stop Simulation': 'إيقاف المحاكاة',
  'Compiling…': 'جارٍ الترجمة…',
  'Uploading…': 'جارٍ الرفع…',
  'Simulation running': 'المحاكاة تعمل',
  'Arduino workbench': 'منضدة أردوينو',
  'New Arduino circuit': 'دائرة أردوينو جديدة',
  'Arduino circuit': 'دائرة أردوينو',
  'Keep this project': 'الإبقاء على هذا المشروع',
  'Add an Arduino Uno to this project': 'إضافة Arduino Uno إلى هذا المشروع',
  'This project also contains other controllers (Raspberry Pi, ESP32, Wiren Board). Start a clean Arduino circuit, or keep working in this project.': 'يحتوي هذا المشروع على متحكمات أخرى (Raspberry Pi وESP32 وWiren Board). ابدأ دائرة أردوينو نظيفة، أو تابع العمل في هذا المشروع.',
  'Start a clean Arduino circuit: an Arduino Uno and a breadboard on an empty workbench.': 'ابدأ دائرة أردوينو نظيفة: لوحة Arduino Uno ولوحة تجارب على منضدة فارغة.',
  'Drag a part onto the canvas, or click it. Click a pin, then another pin, to connect a wire.': 'اسحب القطعة إلى مساحة العمل أو انقر عليها. انقر على طرف ثم على طرف آخر لتوصيل سلك.',
};
