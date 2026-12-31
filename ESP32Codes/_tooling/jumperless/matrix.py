# Executed on the V5 as one bounded Raw REPL request.
import jumperless as j
import time


def nets():
    return [j.get_net_nodes(i) for i in range(1, j.get_num_nets() + 1) if j.get_net_nodes(i)]


def probe(download):
    # Opening CDC UART with DTR can automatically attach the Nano header.
    current = nets()
    if current == original + ["UART_Rx,D1", "UART_Tx,D0"]:
        j.disconnect(j.RX, j.D1)
        j.disconnect(j.TX, j.D0)
        time.sleep_ms(60)
    if nets() != original or j.dac_get(j.BOTTOM_RAIL) != 0:
        raise ValueError("Wiring changed")
    links = []

    def add(a, b, duplicates=0):
        links.append((a, b))
        j.connect(a, b, duplicates)
        time.sleep_ms(10)

    try:
        if mode == "observe":
            add(2, j.GND, 6)
            add(3, j.ADC2)
            time.sleep_ms(120)
            if not 3.0 <= j.adc_get(2) <= 3.6:
                raise ValueError("Supply C3 independently for capture")
            add(38, j.RX)
            time.sleep(120)
            return
        add(1, j.ADC0)
        add(2, j.ADC1)
        add(3, j.ADC2)
        add(j.BOTTOM_RAIL, j.ADC3)
        time.sleep_ms(100)
        for _ in range(8):
            if all(abs(j.adc_get(i)) <= 0.25 for i in range(4)):
                break
            time.sleep_ms(150)
        else:
            raise ValueError("External voltage detected")
        add(2, j.GND, 6)
        if download:
            add(35, 2)
        j.dac_set(j.BOTTOM_RAIL, 5.0)
        time.sleep_ms(100)
        if not 4.6 < j.adc_get(3) < 5.15:
            raise ValueError("Unexpected supply")
        add(38, j.RX)
        add(1, j.BOTTOM_RAIL, 6)
        for i in range(5):
            time.sleep_ms(80)
            vin, ground, output, rail = [sum(j.adc_get(k) for _ in range(8)) / 8 for k in range(4)]
            print("V rail, input, logic, ground", rail, vin - ground, output - ground, ground)
            if not 3.0 <= output - ground <= 3.6 or abs(ground) > 0.25:
                print("OUT_OF_MARGIN RX ONLY")
                break
    finally:
        if mode != "observe":
            j.dac_set(j.BOTTOM_RAIL, 0.0)
        for a, b in links[::-1]:
            j.disconnect(a, b)
        if nets() != original or j.dac_get(j.BOTTOM_RAIL) != 0:
            raise RuntimeError("Check routing")
        print("RESTORED")


print(nets())
if mode in ("boot", "download", "observe"):
    probe(mode == "download")
