# MicroPython for the V5. The host supplies operation and the original net list.
import jumperless as j
import time


def nets():
    return [j.get_net_nodes(i) for i in range(1, j.get_num_nets() + 1) if j.get_net_nodes(i)]


def average(channel):
    return sum(j.adc_get(channel) for _ in range(6)) / 6


def levels():
    ground = average(1 if operation != "run" else 4)
    return ground, average(2) - ground


def monitor(duration_ms):
    start = time.ticks_ms()
    lowest = 10
    highest = 0
    offset = 0
    samples = 0
    while time.ticks_diff(time.ticks_ms(), start) < duration_ms:
        ground, logic = levels()
        if samples < 5:
            print("SAMPLE", ground, logic)
        samples += 1
        lowest = min(lowest, logic)
        highest = max(highest, logic)
        offset = max(offset, abs(ground))
        if not 3.0 <= logic <= 3.58 or abs(ground) > 0.25:
            print("MARGIN", ground, logic)
            break
        time.sleep_ms(150)
    print("SUPPLY", lowest, highest, offset)


def run():
    # Opening CDC UART with DTR can automatically attach the Nano header.
    current = nets()
    if current == original + ["UART_Rx,D1", "UART_Tx,D0"]:
        j.disconnect(j.RX, j.D1)
        j.disconnect(j.TX, j.D0)
        time.sleep_ms(60)
    if nets() != original or j.dac_get(j.BOTTOM_RAIL) != 0:
        raise ValueError("Wiring changed")
    links = []

    def add(a, b, count=0):
        links.append((a, b))
        j.connect(a, b, count)
        time.sleep_ms(15)

    def remove(a, b):
        j.disconnect(a, b)
        links.remove((a, b))

    programming = operation != "run"
    try:
        add(1, j.ADC0)
        add(2, j.ADC1)
        add(3, j.ADC2)
        for _ in range(60):
            if max(abs(average(i)) for i in range(3)) < 0.25:
                break
            time.sleep_ms(120)
        else:
            raise ValueError("External power or residual voltage")
        if programming:
            add(2, j.GND, 12)
            add(35, 2)
            add(1, j.BOTTOM_RAIL, 4)
        else:
            # ADC4 shares the ground switch. ADC1 would consume the direct
            # bottom-rail route and send supply current through another chip.
            remove(2, j.ADC1)
            add(2, j.ADC4)
            add(j.GND, 2, 4)
            add(j.BOTTOM_RAIL, 1, 4)
        if abs(average(0)) >= 0.25 or abs(average(1 if programming else 4)) >= 0.25:
            raise ValueError("Supply not idle")
        remove(1, j.ADC0)
        add(38, j.RX)
        if not programming:
            time.sleep_ms(100)
            required = [(1, int(j.BOTTOM_RAIL)), (2, int(j.GND))]
            for i in range(j.get_num_paths(False)):
                path = j.get_path_info(i)
                if path and path["chips"][2] == -1:
                    pair = (path["node1"], path["node2"])
                    if pair in required:
                        required.remove(pair)
            if required:
                raise ValueError("Missing direct power path")
        j.dac_set(j.BOTTOM_RAIL, 5.0)
        time.sleep_ms(130)
        if programming:
            remove(35, 2)
            time.sleep_ms(60)
            for step in range(2):
                ground, logic = levels()
                print("CHECK", ground, logic)
                if abs(ground) > 0.23 or not 3.08 <= logic <= 3.52:
                    raise ValueError("Unsafe UART levels")
                if step == 0:
                    add(37, j.TX)
                    time.sleep_ms(60)
            print("READY")
        monitor(360000 if programming else 112000)
    except KeyboardInterrupt:
        print("STOP")
    finally:
        if (37, j.TX) in links:
            remove(37, j.TX)
        j.dac_set(j.BOTTOM_RAIL, 0)
        time.sleep_ms(350)
        for a, b in links[::-1]:
            j.disconnect(a, b)
        time.sleep_ms(60)
        if nets() != original or j.dac_get(j.BOTTOM_RAIL) != 0:
            raise RuntimeError("Restore failed")
        print("RESTORED")


run()
