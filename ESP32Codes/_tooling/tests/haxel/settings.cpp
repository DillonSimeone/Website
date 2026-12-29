#include "core/Config.cpp"

using namespace haxel;
constexpr auto path = "/config.json";

int main() {
    for (const char* driver : {R"({"kind":0,"pins":[7]})", R"({"kind":1,"pins":[7,-1]})"}) {
        LittleFS = {};
        LittleFS.files[path] = String("{\"driver\":") + driver +
            R"(,"firstRun":false,"led":{"enabled":true,"pin":-1,"count":90000},"eStopPin":3})";
        Config first;
        assert(first.load());
        JsonDocument saved;
        assert(!deserializeJson(saved, LittleFS.files.at(path).c_str()));
        assert(saved["schemaVersion"] == 1);
        assert(first.driverKind() == hal::DriverKind::MOSFET);
        assert(first.driverConfig().pins[0] == 7);
        assert(first.ledConfig().count == boardContract::countMax);
        assert(first.ledConfig().pin == boardContract::pinDefault);
        assert(LittleFS.commits == 1);
        Config reboot;
        assert(reboot.load());
        assert(reboot.eStopPin() == 3);
        assert(reboot.driverKind() == hal::DriverKind::MOSFET);
        assert(LittleFS.commits == 1);
    }
    const String good = R"({"driver":{"kind":1,"pins":[6,7,8]}})";
    for (Fault fault : {Fault::writeOpen, Fault::shortWrite, Fault::rename}) {
        LittleFS = {};
        LittleFS.files[path] = good;
        Config cfg;
        assert(cfg.load());
        assert(cfg.driverKind() == hal::DriverKind::L298N);
        cfg.setEStopPin(4);
        LittleFS.fault = fault;
        assert(!cfg.save());
        assert(LittleFS.files.at(path) == good && LittleFS.files.size() == 1);
        LittleFS.fault = Fault::none;
        assert(cfg.save() && cfg.save());
        assert(LittleFS.commits == 1);
        Config reboot;
        assert(reboot.load() && reboot.eStopPin() == 4);
    }
    LittleFS = {};
    LittleFS.files[path] = good;
    LittleFS.fault = Fault::readOpen;
    Config unreadable;
    assert(!unreadable.load() && LittleFS.files.at(path) == good);
    LittleFS.fault = Fault::none;
    LittleFS.files[path] = "{";
    assert(!unreadable.load() && LittleFS.files.at(path) == "{");
    LittleFS.files[path] = R"({"driver":{"kind":0}})";
    LittleFS.fault = Fault::rename;
    delay(10);
    Config migrated;
    assert(migrated.load() && LittleFS.commits == 0);
    LittleFS.fault = Fault::none;
    nowMs += 1001;
    migrated.flushIfDirty();
    assert(LittleFS.commits == 1);
}
